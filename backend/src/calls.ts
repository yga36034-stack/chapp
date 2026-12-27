/** Çağrı durumu: ringing -> accepted -> ended | rejected | missed. Geçişler atomiktir. */
import { createHmac } from 'node:crypto';
import { and, eq, inArray, lt, or } from 'drizzle-orm';
import type { Call, CallKind, IceServer } from '../../packages/types/src';
import { fail, type Config, type DB } from './core';
import { callSessions as calls, conversations } from './schema';
import type { Emit, Social } from './social';

const RING_MS = 30_000;

export function createCalls(db: DB, social: Social, emit: Emit, config: Config) {
  type Row = typeof calls.$inferSelect;
  async function out(r: Row): Promise<Call> {
    const [caller] = await social.usersByIds([r.callerId]);
    return {
      id: r.id, conversationId: r.conversationId, kind: r.kind, status: r.status,
      caller, calleeId: r.calleeId, createdAt: r.createdAt.toISOString(),
    };
  }
  async function announce(r: Row) {
    const call = await out(r);
    emit([r.callerId, r.calleeId], 'call:updated', call);
    return call;
  }
  async function transition(id: string, from: Row['status'][], to: Row['status']) {
    const [r] = await db.update(calls).set({
      status: to, ...(to === 'accepted' ? { answeredAt: new Date() } : { endedAt: new Date() }),
    }).where(and(eq(calls.id, id), inArray(calls.status, from))).returning();
    return r;
  }
  async function get(id: string, me: string) {
    const r = await db.query.callSessions.findFirst({ where: eq(calls.id, id) });
    if (!r || (r.callerId !== me && r.calleeId !== me)) return fail(404, 'call_not_found');
    return r;
  }
  const activeOf = (userId: string) => db.select().from(calls).where(and(
    or(eq(calls.callerId, userId), eq(calls.calleeId, userId)), inArray(calls.status, ['ringing', 'accepted'])));

  async function expire() {
    const old = await db.select().from(calls)
      .where(and(eq(calls.status, 'ringing'), lt(calls.createdAt, new Date(Date.now() - RING_MS))));
    for (const r of old) {
      const done = await transition(r.id, ['ringing'], 'missed');
      if (done) await announce(done);
    }
  }
  const timer = setInterval(() => void expire().catch(console.error), 5000);

  async function invite(me: string, conversationId: string, kind: CallKind) {
    await social.membership(me, conversationId);
    const conv = await db.query.conversations.findFirst({ where: eq(conversations.id, conversationId) });
    if (conv?.type !== 'direct') fail(400, 'group_calls_not_supported');
    const callee = (await social.memberIds(conversationId)).find((x) => x !== me);
    if (!callee || !(await social.areFriends(me, callee))) return fail(403, 'not_friends');
    await expire();
    if ((await activeOf(me)).length || (await activeOf(callee)).length) fail(409, 'busy');
    const [r] = await db.insert(calls).values({ conversationId, callerId: me, calleeId: callee, kind }).returning();
    const call = await out(r);
    emit([callee], 'call:incoming', call);
    return call;
  }

  async function accept(me: string, id: string) {
    const r = await get(id, me);
    if (r.calleeId !== me) fail(403, 'not_callee');
    const done = await transition(id, ['ringing'], 'accepted');
    if (!done) return fail(409, 'call_unavailable');
    return announce(done);
  }
  async function reject(me: string, id: string) {
    const r = await get(id, me);
    if (r.calleeId !== me) fail(403, 'not_callee');
    const done = await transition(id, ['ringing'], 'rejected');
    if (done) await announce(done);
  }
  async function end(me: string, id: string) {
    const r = await get(id, me);
    const done = await transition(id, [r.status === 'ringing' ? 'ringing' : 'accepted'], r.status === 'ringing' ? 'missed' : 'ended');
    if (done) await announce(done);
  }
  /** Sinyal yalnızca kabul edilmiş çağrının taraflarına iletilir. */
  async function peerOf(me: string, id: string) {
    const r = await get(id, me);
    if (r.status !== 'accepted') fail(409, 'call_unavailable');
    return r.callerId === me ? r.calleeId : r.callerId;
  }
  async function dropUser(userId: string) {
    for (const r of await activeOf(userId)) await end(userId, r.id);
  }

  /** coturn "use-auth-secret": kısa ömürlü TURN kimliği. */
  function iceServers(userId: string): IceServer[] {
    const list: IceServer[] = [{ urls: config.stunUrls }];
    if (config.turn.urls.length && config.turn.secret) {
      const username = `${Math.floor(Date.now() / 1000) + 3600}:${userId}`;
      const credential = createHmac('sha1', config.turn.secret).update(username).digest('base64');
      list.push({ urls: config.turn.urls, username, credential });
    }
    return list;
  }

  return { invite, accept, reject, end, peerOf, dropUser, iceServers, stop: () => clearInterval(timer) };
}
export type Calls = ReturnType<typeof createCalls>;

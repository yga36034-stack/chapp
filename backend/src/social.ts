/** Arkadaşlık ve grup servisi. */
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { Conversation, FriendRequest, User } from '../../packages/types/src';
import { fail, pair, type DB } from './core';
import {
  blocks, conversationMembers as members, conversations, friendRequests, friendships, messages, users,
} from './schema';
import type { Storage } from './storage';

export type Emit = (userIds: string[], event: string, payload?: unknown) => void;

export function createSocial(db: DB, storage: Storage, emit: Emit) {
  async function toUser(u: typeof users.$inferSelect): Promise<User> {
    return {
      id: u.id, username: u.username!, displayName: u.displayName,
      avatarUrl: u.avatarKey ? await storage.downloadUrl(u.avatarKey) : null,
    };
  }
  const usersByIds = async (ids: string[]) =>
    ids.length ? Promise.all((await db.select().from(users).where(inArray(users.id, ids))).map(toUser)) : [];

  async function areFriends(a: string, b: string) {
    const [x, y] = pair(a, b);
    return Boolean(await db.query.friendships.findFirst({ where: and(eq(friendships.userA, x), eq(friendships.userB, y)) }));
  }
  async function isBlocked(a: string, b: string) {
    return Boolean(await db.query.blocks.findFirst({
      where: or(and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)), and(eq(blocks.blockerId, b), eq(blocks.blockedId, a))),
    }));
  }
  async function friendIds(userId: string) {
    const rows = await db.select().from(friendships).where(or(eq(friendships.userA, userId), eq(friendships.userB, userId)));
    return rows.map((r) => (r.userA === userId ? r.userB : r.userA));
  }

  async function makeFriends(a: string, b: string) {
    const [userA, userB] = pair(a, b);
    await db.insert(friendships).values({ userA, userB }).onConflictDoNothing();
  }

  async function invite(me: string, username: string) {
    const target = await db.query.users.findFirst({ where: eq(users.username, username.replace(/^@/, '').toLowerCase()) });
    // engellenen kişi ile "yok" aynı yanıtı alır
    if (!target || (await isBlocked(me, target.id))) return fail(404, 'user_not_found');
    if (target.id === me) fail(400, 'cannot_invite_self');
    if (await areFriends(me, target.id)) fail(409, 'already_friends');
    const reverse = await db.update(friendRequests).set({ status: 'accepted' })
      .where(and(eq(friendRequests.fromId, target.id), eq(friendRequests.toId, me), eq(friendRequests.status, 'pending')))
      .returning();
    if (reverse.length) await makeFriends(me, target.id);
    else await db.insert(friendRequests).values({ fromId: me, toId: target.id }).onConflictDoNothing();
    emit([me, target.id], 'friends:changed');
    return { status: reverse.length ? ('accepted' as const) : ('pending' as const) };
  }

  async function respond(me: string, requestId: string, accept: boolean) {
    const [r] = await db.update(friendRequests).set({ status: accept ? 'accepted' : 'rejected' })
      .where(and(eq(friendRequests.id, requestId), eq(friendRequests.toId, me), eq(friendRequests.status, 'pending')))
      .returning();
    if (!r) return fail(404, 'request_not_found');
    if (accept) await makeFriends(me, r.fromId);
    emit([me, r.fromId], 'friends:changed');
  }

  async function listRequests(me: string) {
    const rows = await db.select().from(friendRequests).where(and(
      eq(friendRequests.status, 'pending'), or(eq(friendRequests.fromId, me), eq(friendRequests.toId, me))));
    const map = new Map((await usersByIds(rows.flatMap((r) => [r.fromId, r.toId]))).map((u) => [u.id, u]));
    const out = (r: (typeof rows)[number]): FriendRequest =>
      ({ id: r.id, from: map.get(r.fromId)!, to: map.get(r.toId)!, createdAt: r.createdAt.toISOString() });
    return { incoming: rows.filter((r) => r.toId === me).map(out), outgoing: rows.filter((r) => r.fromId === me).map(out) };
  }

  async function unfriend(me: string, other: string) {
    const [userA, userB] = pair(me, other);
    await db.delete(friendships).where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)));
    emit([me, other], 'friends:changed');
  }

  async function block(me: string, other: string) {
    if (me === other) fail(400, 'cannot_block_self');
    if (!(await db.query.users.findFirst({ where: eq(users.id, other) }))) fail(404, 'user_not_found');
    await db.insert(blocks).values({ blockerId: me, blockedId: other }).onConflictDoNothing();
    await db.delete(friendRequests).where(and(eq(friendRequests.status, 'pending'), or(
      and(eq(friendRequests.fromId, me), eq(friendRequests.toId, other)),
      and(eq(friendRequests.fromId, other), eq(friendRequests.toId, me)))));
    await unfriend(me, other);
  }

  /** Her konuşma erişimi buradan geçer (IDOR koruması). */
  async function membership(userId: string, conversationId: string) {
    const m = await db.query.conversationMembers.findFirst({
      where: and(eq(members.conversationId, conversationId), eq(members.userId, userId)),
    });
    return m ?? fail(404, 'conversation_not_found');
  }
  const memberIds = async (conversationId: string) =>
    (await db.select({ id: members.userId }).from(members).where(eq(members.conversationId, conversationId))).map((r) => r.id);

  async function requireAllFriends(me: string, ids: string[]) {
    const friends = new Set(await friendIds(me));
    if (ids.some((id) => !friends.has(id))) fail(403, 'not_friends');
  }

  async function openDirect(me: string, other: string) {
    if (!(await areFriends(me, other))) fail(403, 'not_friends');
    const directKey = pair(me, other).join(':');
    await db.transaction(async (tx) => {
      const [c] = await tx.insert(conversations).values({ type: 'direct', directKey }).onConflictDoNothing().returning();
      if (c) await tx.insert(members).values([{ conversationId: c.id, userId: me }, { conversationId: c.id, userId: other }]);
    });
    const c = (await db.query.conversations.findFirst({ where: eq(conversations.directKey, directKey) }))!;
    emit([me, other], 'conversation:changed', { conversationId: c.id });
    return { id: c.id };
  }

  async function createGroup(me: string, title: string, others: string[]) {
    const ids = [...new Set(others)].filter((x) => x !== me);
    await requireAllFriends(me, ids);
    const id = await db.transaction(async (tx) => {
      const [c] = await tx.insert(conversations).values({ type: 'group', title }).returning();
      await tx.insert(members).values([
        { conversationId: c.id, userId: me, role: 'admin' as const },
        ...ids.map((userId) => ({ conversationId: c.id, userId })),
      ]);
      return c.id;
    });
    emit([me, ...ids], 'conversation:changed', { conversationId: id });
    return { id };
  }

  async function requireGroupAdmin(me: string, conversationId: string) {
    const m = await membership(me, conversationId);
    const c = await db.query.conversations.findFirst({ where: eq(conversations.id, conversationId) });
    if (c?.type !== 'group' || m.role !== 'admin') fail(403, 'admin_required');
  }
  const changed = async (conversationId: string, extra: string[] = []) =>
    emit([...(await memberIds(conversationId)), ...extra], 'conversation:changed', { conversationId });

  async function addMembers(me: string, conversationId: string, ids: string[]) {
    await requireGroupAdmin(me, conversationId);
    await requireAllFriends(me, ids);
    for (const id of ids) if (await isBlocked(me, id)) fail(403, 'not_friends');
    const [{ max }] = await db.select({ max: sql<string>`coalesce(max(${messages.seq}), 0)` })
      .from(messages).where(eq(messages.conversationId, conversationId));
    const seq = Number(max);
    await db.insert(members)
      .values(ids.map((userId) => ({ conversationId, userId, joinedSeq: seq, lastReadSeq: seq, lastDeliveredSeq: seq })))
      .onConflictDoNothing();
    await changed(conversationId);
  }

  /** Yönetici başkasını çıkarır; herkes kendisi ayrılabilir. */
  async function removeMember(me: string, conversationId: string, userId: string) {
    if (me === userId) {
      await membership(me, conversationId);
      const c = await db.query.conversations.findFirst({ where: eq(conversations.id, conversationId) });
      if (c?.type !== 'group') fail(400, 'not_a_group');
    } else await requireGroupAdmin(me, conversationId);
    await db.delete(members).where(and(eq(members.conversationId, conversationId), eq(members.userId, userId)));
    const rest = await db.select().from(members).where(eq(members.conversationId, conversationId));
    if (!rest.length) await db.delete(conversations).where(eq(conversations.id, conversationId));
    else if (!rest.some((r) => r.role === 'admin')) {
      await db.update(members).set({ role: 'admin' })
        .where(and(eq(members.conversationId, conversationId), eq(members.userId, rest[0].userId)));
    }
    await changed(conversationId, [userId]);
  }

  async function setRole(me: string, conversationId: string, userId: string, role: 'admin' | 'member') {
    await requireGroupAdmin(me, conversationId);
    if (me === userId) fail(400, 'cannot_change_own_role');
    await db.update(members).set({ role }).where(and(eq(members.conversationId, conversationId), eq(members.userId, userId)));
    await changed(conversationId);
  }

  async function listConversations(
    me: string, lastMessage: (conversationId: string, after: number) => Promise<Conversation['lastMessage']>,
  ): Promise<Conversation[]> {
    const mine = await db.select().from(members).where(eq(members.userId, me));
    const result = await Promise.all(mine.map(async (m) => {
      const c = (await db.query.conversations.findFirst({ where: eq(conversations.id, m.conversationId) }))!;
      const rows = await db.select().from(members).where(eq(members.conversationId, c.id));
      const map = new Map((await usersByIds(rows.map((r) => r.userId))).map((u) => [u.id, u]));
      const [{ n }] = await db.select({ n: sql<string>`count(*)` }).from(messages).where(and(
        eq(messages.conversationId, c.id), sql`${messages.seq} > ${m.lastReadSeq}`,
        sql`${messages.senderId} <> ${me}`, sql`${messages.deletedAt} is null`));
      return {
        id: c.id, type: c.type, title: c.title,
        photoUrl: c.photoKey ? await storage.downloadUrl(c.photoKey) : null,
        members: rows.map((r) => ({
          ...map.get(r.userId)!, role: r.role, lastReadSeq: r.lastReadSeq, lastDeliveredSeq: r.lastDeliveredSeq,
        })),
        lastMessage: await lastMessage(c.id, m.joinedSeq),
        unread: Number(n),
      };
    }));
    return result.sort((a, b) => (b.lastMessage?.seq ?? 0) - (a.lastMessage?.seq ?? 0));
  }

  return {
    invite, respond, listRequests, unfriend, block, areFriends, isBlocked, friendIds, usersByIds, toUser,
    membership, memberIds, openDirect, createGroup, requireGroupAdmin, changed, addMembers, removeMember, setRole,
    listConversations,
  };
}
export type Social = ReturnType<typeof createSocial>;

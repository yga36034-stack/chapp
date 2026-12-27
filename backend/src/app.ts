import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { createAdapter } from '@socket.io/redis-adapter';
import { and, eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { Server } from 'socket.io';
import { z, ZodError } from 'zod';
import type { ClientToServer, ServerToClient } from '../../packages/types/src';
import { createAuth } from './auth';
import { createCalls } from './calls';
import { createDeps, fail, HttpError, type Config } from './core';
import { createMessaging, MAX_UPLOAD, sendSchema, uploadSchema } from './messaging';
import { blocks, conversations, devices, stickers, users } from './schema';
import { createSocial, type Emit } from './social';
import { createStorage } from './storage';

export async function buildApp(config: Config) {
  const deps = createDeps(config);
  const { db, redis, pool } = deps;
  const storage = createStorage(config);
  const app = Fastify({ trustProxy: config.trustProxy, bodyLimit: 64 * 1024, logger: { level: process.env.LOG_LEVEL ?? 'info',
    // imzalı URL'ler ve OAuth kodları loglara düşmesin
    serializers: { req: (r) => ({ method: r.method, url: r.url.split('?')[0] }) } } });

  await app.register(cors, { origin: config.corsOrigins, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute', redis, nameSpace: 'rl:' });

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.code });
    if (err instanceof ZodError) return reply.code(400).send({ error: 'invalid_input' });
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.statusCode === 429 ? 'rate_limited' : 'bad_request' });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'internal_error' });
  });

  const io = new Server<ClientToServer, ServerToClient>(app.server, {
    cors: { origin: config.corsOrigins }, maxHttpBufferSize: 64 * 1024,
  });
  const sub = redis.duplicate();
  const pub = redis.duplicate();
  io.adapter(createAdapter(pub, sub));
  const emit: Emit = (ids, event, payload) => {
    if (!ids.length) return;
    const rooms = ids.map((i) => `user:${i}`);
    (io.to(rooms) as unknown as { emit(e: string, p?: unknown): void }).emit(event, payload);
  };

  const auth = createAuth(deps, storage, (family) => io.in(`session:${family}`).disconnectSockets(true));
  const social = createSocial(db, storage, emit);
  const chat = createMessaging(db, storage, social, emit, config.publicUrl);
  const calls = createCalls(db, social, emit, config);

  auth.routes(app);
  const me = async (req: Parameters<typeof auth.requireUser>[0]) => (await auth.requireUser(req)).userId;
  const uuid = z.uuid();
  const param = (req: { params: unknown }, name = 'id') => uuid.parse((req.params as Record<string, string>)[name]);

  app.get('/health', async () => ({ ok: true }));

  app.get('/me', async (req) => auth.me(await me(req)));
  app.patch('/me', async (req) => {
    const userId = await me(req);
    const b = z.object({ displayName: z.string().trim().min(1).max(50).optional(), avatarAttachmentId: uuid.optional() }).parse(req.body);
    const avatar = b.avatarAttachmentId ? await chat.ownUpload(userId, b.avatarAttachmentId, 'avatar') : null;
    if (avatar && !avatar.uploaded) fail(400, 'upload_incomplete');
    if (b.displayName || avatar) {
      await db.update(users).set({ displayName: b.displayName, avatarKey: avatar?.storageKey }).where(eq(users.id, userId));
    }
    return auth.me(userId);
  });

  app.get('/friends', async (req) => social.usersByIds(await social.friendIds(await me(req))));
  app.get('/friends/requests', async (req) => social.listRequests(await me(req)));
  app.post('/friends/requests', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const userId = await me(req);
    return social.invite(userId, z.object({ username: z.string().min(3).max(21) }).parse(req.body).username);
  });
  app.post('/friends/requests/:id', async (req, reply) => {
    await social.respond(await me(req), param(req), z.object({ accept: z.boolean() }).parse(req.body).accept);
    return reply.code(204).send();
  });
  app.delete('/friends/:id', async (req, reply) => {
    await social.unfriend(await me(req), param(req));
    return reply.code(204).send();
  });
  app.get('/blocks', async (req) => {
    const userId = await me(req);
    const rows = await db.query.blocks.findMany({ where: (b, { eq: is }) => is(b.blockerId, userId) });
    return social.usersByIds(rows.map((r) => r.blockedId));
  });
  app.post('/blocks/:id', async (req, reply) => {
    await social.block(await me(req), param(req));
    return reply.code(204).send();
  });
  app.delete('/blocks/:id', async (req, reply) => {
    const userId = await me(req);
    const other = param(req);
    await db.delete(blocks).where(and(eq(blocks.blockerId, userId), eq(blocks.blockedId, other)));
    return reply.code(204).send();
  });

  app.get('/conversations', async (req) => social.listConversations(await me(req), chat.last));
  app.post('/conversations/direct', async (req) =>
    social.openDirect(await me(req), z.object({ userId: uuid }).parse(req.body).userId));
  const groupTitle = z.string().trim().min(1).max(60);
  const memberList = z.array(uuid).min(1).max(100);
  app.post('/conversations/group', async (req) => {
    const userId = await me(req);
    const b = z.object({ title: groupTitle, memberIds: memberList }).parse(req.body);
    return social.createGroup(userId, b.title, b.memberIds);
  });
  app.patch('/conversations/:id', async (req, reply) => {
    const userId = await me(req);
    const id = param(req);
    await social.requireGroupAdmin(userId, id);
    const b = z.object({ title: groupTitle.optional(), photoAttachmentId: uuid.optional() }).parse(req.body);
    const photo = b.photoAttachmentId ? await chat.ownUpload(userId, b.photoAttachmentId, 'avatar') : null;
    if (photo && !photo.uploaded) fail(400, 'upload_incomplete');
    if (b.title || photo) {
      await db.update(conversations).set({ title: b.title, photoKey: photo?.storageKey }).where(eq(conversations.id, id));
    }
    await social.changed(id);
    return reply.code(204).send();
  });
  app.post('/conversations/:id/members', async (req, reply) => {
    await social.addMembers(await me(req), param(req), z.object({ memberIds: memberList }).parse(req.body).memberIds);
    return reply.code(204).send();
  });
  app.delete('/conversations/:id/members/:userId', async (req, reply) => {
    await social.removeMember(await me(req), param(req), param(req, 'userId'));
    return reply.code(204).send();
  });
  app.patch('/conversations/:id/members/:userId', async (req, reply) => {
    const { role } = z.object({ role: z.enum(['admin', 'member']) }).parse(req.body);
    await social.setRole(await me(req), param(req), param(req, 'userId'), role);
    return reply.code(204).send();
  });

  app.get('/conversations/:id/messages', async (req) => {
    const userId = await me(req);
    const { before } = z.object({ before: z.coerce.number().int().positive().optional() }).parse(req.query);
    return chat.history(userId, param(req), before);
  });
  app.post('/conversations/:id/messages', async (req) => chat.send(await me(req), param(req), sendSchema.parse(req.body)));
  app.patch('/messages/:id', async (req) => {
    const userId = await me(req);
    return chat.edit(userId, param(req), z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body).body);
  });
  app.delete('/messages/:id', async (req) => chat.remove(await me(req), param(req)));

  app.post('/uploads', async (req) => chat.createUpload(await me(req), uploadSchema.parse(req.body)));
  app.post('/uploads/:id/complete', async (req) => chat.completeUpload(await me(req), param(req)));

  const local = storage.local;
  if (local) {
    app.addContentTypeParser(/^(image|video|audio)\//, { parseAs: 'buffer', bodyLimit: MAX_UPLOAD }, (_r, body, done) => done(null, body));
    const access = (method: string, req: { params: unknown; query: unknown }) => {
      const key = (req.params as { '*': string })['*'];
      const q = z.object({ exp: z.coerce.number(), sig: z.string() }).parse(req.query);
      if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(key) || !local.verify(method, key, q.exp, q.sig)) fail(403, 'bad_signature');
      return key;
    };
    app.put('/files/*', { bodyLimit: MAX_UPLOAD }, async (req, reply) => {
      const key = access('PUT', req);
      const a = await db.query.messageAttachments.findFirst({ where: (t, { eq: is }) => is(t.storageKey, key) });
      const body = req.body as Buffer;
      if (!a || a.uploaded || !Buffer.isBuffer(body) || body.length !== a.size) fail(400, 'upload_incomplete');
      await local.write(key, body);
      return reply.code(200).send({});
    });
    app.get('/files/*', async (req, reply) => {
      const key = access('GET', req);
      const a = await db.query.messageAttachments.findFirst({ where: (t, { eq: is }) => is(t.storageKey, key) });
      if (!a || (await storage.size(key)) === null) return fail(404, 'not_found');
      return reply.header('content-type', a.mime).header('content-length', a.size)
        .header('x-content-type-options', 'nosniff').header('cross-origin-resource-policy', 'cross-origin')
        .header('cache-control', 'private, max-age=3600').send(local.read(key));
    });
  }

  app.get('/stickers', async () => (await db.select().from(stickers)).map((s) => ({
    id: s.id, pack: s.pack, name: s.name, url: `${config.publicUrl}/stickers/${s.id}.svg`,
  })));
  app.get('/stickers/:file', async (req, reply) => {
    const id = uuid.parse((req.params as { file: string }).file.replace(/\.svg$/, ''));
    const s = await db.query.stickers.findFirst({ where: eq(stickers.id, id) });
    if (!s) return fail(404, 'not_found');
    return reply.header('content-type', 'image/svg+xml').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
      .header('cache-control', 'public, max-age=86400').send(s.svg);
  });

  app.get('/gifs', async (req) => {
    await me(req);
    if (!config.giphyKey) fail(503, 'gifs_not_configured');
    const { q } = z.object({ q: z.string().max(50).default('') }).parse(req.query);
    const url = new URL(`https://api.giphy.com/v1/gifs/${q ? 'search' : 'trending'}`);
    url.search = new URLSearchParams({ api_key: config.giphyKey, limit: '24', rating: 'g', ...(q ? { q } : {}) }).toString();
    const res = await fetch(url);
    if (!res.ok) fail(502, 'gif_provider_failed');
    const { data } = (await res.json()) as { data: { id: string; images: Record<string, { url: string }> }[] };
    return data.map((g) => ({ id: g.id, url: g.images.downsized.url, previewUrl: g.images.fixed_width_small.url }));
  });

  app.get('/calls/ice', async (req) => calls.iceServers(await me(req)));
  app.post('/devices', async (req, reply) => {
    const userId = await me(req);
    const b = z.object({ platform: z.enum(['web', 'android', 'desktop']), pushToken: z.string().max(512).optional() }).parse(req.body);
    if (b.pushToken) {
      await db.insert(devices).values({ userId, ...b }).onConflictDoUpdate({ target: devices.pushToken, set: { userId, lastSeenAt: new Date() } });
    } else await db.insert(devices).values({ userId, platform: b.platform });
    return reply.code(204).send();
  });

  // ---- WebSocket ----
  io.use(async (socket, next) => {
    const session = await auth.verifyAccess(socket.handshake.auth?.token).catch(() => null);
    if (!session) return next(new Error('unauthorized'));
    socket.data = session;
    next();
  });

  io.on('connection', (socket) => {
    const { userId, familyId } = socket.data as { userId: string; familyId: string };
    void socket.join([`user:${userId}`, `session:${familyId}`]);
    let budget = 200; // 10 saniyede olay sınırı (ICE adayları dahil)
    const reset = setInterval(() => { budget = 200; }, 10_000);
    const activeCalls = new Set<string>();

    socket.use((_packet, next) => (budget-- > 0 ? next() : next(new Error('rate_limited'))));

    type AckFn = (r: unknown) => void;
    const on = <S extends z.ZodType>(event: string, schema: S, fn: (p: z.infer<S>) => Promise<unknown>) => {
      (socket as unknown as { on(e: string, f: (p: unknown, ack?: AckFn) => void): void }).on(event, async (raw, ack) => {
        const reply = typeof ack === 'function' ? ack : undefined;
        try {
          const data = await fn(schema.parse(raw)); // reply yokken de çalışmalı
          reply?.({ ok: true, data });
        } catch (e) {
          if (!(e instanceof HttpError) && !(e instanceof ZodError)) app.log.error(e);
          reply?.({ ok: false, error: e instanceof HttpError ? e.code : e instanceof ZodError ? 'invalid_input' : 'internal_error' });
        }
      });
    };
    const conv = z.object({ conversationId: uuid });
    const call = z.object({ callId: uuid });

    on('message:send', sendSchema.extend({ conversationId: uuid }), ({ conversationId, ...m }) => chat.send(userId, conversationId, m));
    on('receipt', conv.extend({ seq: z.number().int().positive(), kind: z.enum(['delivered', 'read']) }),
      (p) => chat.receipt(userId, p.conversationId, p.seq, p.kind));
    on('typing', conv, async ({ conversationId }) => {
      await social.membership(userId, conversationId);
      emit((await social.memberIds(conversationId)).filter((x) => x !== userId), 'typing', { conversationId, userId });
    });
    on('call:invite', conv.extend({ kind: z.enum(['audio', 'video']) }), async (p) => {
      const c = await calls.invite(userId, p.conversationId, p.kind);
      activeCalls.add(c.id);
      return c;
    });
    on('call:accept', call, async ({ callId }) => {
      const c = await calls.accept(userId, callId);
      activeCalls.add(callId);
      socket.to(`user:${userId}`).emit('call:taken', { callId });
      return c;
    });
    on('call:reject', call, async ({ callId }) => {
      await calls.reject(userId, callId);
      socket.to(`user:${userId}`).emit('call:taken', { callId });
    });
    on('call:end', call, ({ callId }) => calls.end(userId, callId));
    on('rtc:signal', call.extend({
      signal: z.union([
        z.object({ type: z.enum(['offer', 'answer']), sdp: z.string().max(50_000) }),
        z.object({ type: z.literal('candidate'), candidate: z.record(z.string(), z.unknown()) }),
      ]),
    }), async (p) => {
      emit([await calls.peerOf(userId, p.callId)], 'rtc:signal', { callId: p.callId, signal: p.signal });
    });

    socket.on('disconnect', () => {
      clearInterval(reset);
      // bu sekmenin katıldığı çağrılar kapanır
      for (const id of activeCalls) void calls.end(userId, id).catch(() => undefined);
    });
  });

  app.addHook('preClose', async () => {
    calls.stop();
    io.local.disconnectSockets(true);
  });
  app.addHook('onClose', async () => {
    await new Promise((r) => setTimeout(r, 100));
    pub.disconnect(); sub.disconnect(); redis.disconnect();
    await pool.end();
  });
  return app;
}

import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import type { AuthResult, Me } from '../../packages/types/src';
import { fail, hashPassword, randomToken, sha256, verifyPassword, type Deps } from './core';
import { oauthAccounts, sessions, users } from './schema';
import type { Storage } from './storage';

const username = z.string().trim().toLowerCase().transform((s) => s.replace(/^@/, ''))
  .pipe(z.string().regex(/^[a-z0-9_]{3,20}$/));
const email = z.string().trim().toLowerCase().pipe(z.email());
const challengeRe = /^[A-Za-z0-9_-]{43}$/;
const isUnique = (e: unknown) =>
  ((e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code) === '23505';

export function createAuth({ config, db, redis }: Deps, storage: Storage, onRevoked: (familyId: string) => void) {
  const key = new TextEncoder().encode(config.jwtSecret);
  const sign = (claims: Record<string, string>, ttl: string) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(ttl).sign(key);

  async function verifyAccess(token: string | undefined) {
    try {
      const { payload } = await jwtVerify(token ?? '', key, { algorithms: ['HS256'] });
      if (payload.typ !== 'access') return null;
      if (await redis.exists(`revoked:${payload.fam}`)) return null;
      return { userId: payload.sub as string, familyId: payload.fam as string };
    } catch { return null; }
  }
  async function requireUser(req: FastifyRequest) {
    const header = req.headers.authorization;
    return (await verifyAccess(header?.startsWith('Bearer ') ? header.slice(7) : undefined)) ?? fail(401, 'unauthorized');
  }

  async function me(userId: string): Promise<Me> {
    const u = await db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!u?.username) return fail(401, 'unauthorized');
    return {
      id: u.id, username: u.username, displayName: u.displayName, email: u.email,
      avatarUrl: u.avatarKey ? await storage.downloadUrl(u.avatarKey) : null,
    };
  }

  async function issue(userId: string, familyId: string = randomUUID()) {
    const refreshToken = randomToken();
    await db.insert(sessions).values({
      userId, familyId, tokenHash: sha256(refreshToken), expiresAt: new Date(Date.now() + 30 * 864e5),
    });
    return { accessToken: await sign({ typ: 'access', sub: userId, fam: familyId }, '15m'), refreshToken };
  }

  async function revokeFamily(familyId: string) {
    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.familyId, familyId));
    await redis.set(`revoked:${familyId}`, '1', 'EX', 16 * 60);
    onRevoked(familyId);
  }

  async function result(user: typeof users.$inferSelect): Promise<AuthResult> {
    if (!user.username) {
      const base = user.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16);
      return {
        status: 'needs_username',
        onboardingToken: await sign({ typ: 'onboarding', sub: user.id }, '30m'),
        suggested: base.length >= 3 ? base : `kullanici${Math.floor(Math.random() * 10000)}`,
      };
    }
    return { status: 'ok', ...(await issue(user.id)), user: await me(user.id) };
  }

  /** Google kimliğini hesaba bağlar (yoksa oluşturur). */
  async function googleUser(sub: string, mail: string, name: string) {
    const linked = await db.query.oauthAccounts.findFirst({
      where: and(eq(oauthAccounts.provider, 'google'), eq(oauthAccounts.providerUserId, sub)),
    });
    if (linked) return linked.userId;
    let user = await db.query.users.findFirst({ where: eq(users.email, mail) });
    if (user && !user.emailVerified) {
      // Doğrulanmamış şifreli hesabı başkası açmış olabilir: şifreyi ve oturumları düşür.
      const old = await db.select().from(sessions).where(eq(sessions.userId, user.id));
      for (const f of new Set(old.map((s) => s.familyId))) await revokeFamily(f);
      await db.update(users).set({ passwordHash: null, emailVerified: true }).where(eq(users.id, user.id));
    }
    user ??= (await db.insert(users).values({ email: mail, emailVerified: true, displayName: name }).returning())[0];
    await db.insert(oauthAccounts).values({ userId: user.id, provider: 'google', providerUserId: sub });
    return user.id;
  }

  async function revokeAll(userId: string) {
    const all = await db.select().from(sessions).where(eq(sessions.userId, userId));
    for (const f of new Set(all.map((s) => s.familyId))) await revokeFamily(f);
  }

  async function sendMail(to: string, subject: string, text: string) {
    const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
    if (!user || !pass) return fail(503, 'mail_not_configured');
    const smtp = nodemailer.createTransport({
      service: 'gmail', auth: { user, pass: pass.replace(/\s/g, '') }, connectionTimeout: 10000,
    });
    await smtp.sendMail({ from: { name: 'Chapp', address: user }, to, subject, text })
      .catch(() => fail(502, 'mail_failed'));
  }

  /** Yalnızca bu hesaba ait 6 haneli kod; 1 dakika geçerlidir. */
  async function sendCode(userId: string, to: string) {
    // Süresi dolmamış kod varsa aynısı yeniden gönderilir; eski e-postadaki kod da geçerli kalır.
    const raw = await redis.get(`mail:${userId}`);
    const old = raw ? (JSON.parse(raw) as { code: string; to: string }) : null;
    const code = old?.to === to ? old.code : String(randomInt(100000, 1000000));
    await redis.set(`mail:${userId}`, JSON.stringify({ code, to, tries: 0 }), 'EX', 60);
    await sendMail(to, 'Chapp doğrulama kodu', `Kodun: ${code}\n1 dakika geçerlidir.`);
  }

  async function account(userId: string, password?: string) {
    const u = (await db.query.users.findFirst({ where: eq(users.id, userId) }))!;
    if (password !== undefined && u.passwordHash && !(await verifyPassword(password, u.passwordHash))) fail(403, 'wrong_password');
    return u;
  }

  function accountRoutes(app: FastifyInstance) {
    const config = { rateLimit: { max: 5, timeWindow: '1 minute' } };
    const password = z.string().max(128).default('');

    app.get('/account', async (req) => {
      const u = await account((await requireUser(req)).userId);
      return { email: u.email, username: u.username, emailVerified: u.emailVerified, hasPassword: !!u.passwordHash };
    });
    app.post('/account/username', { config }, async (req) => {
      const { userId } = await requireUser(req);
      const b = z.object({ username }).parse(req.body);
      try { await db.update(users).set({ username: b.username }).where(eq(users.id, userId)); }
      catch (e) { if (isUnique(e)) fail(409, 'username_taken'); throw e; }
      return {};
    });
    app.post('/account/password', { config }, async (req) => {
      const { userId } = await requireUser(req);
      const b = z.object({ password, next: z.string().min(8).max(128) }).parse(req.body);
      await account(userId, b.password);
      await db.update(users).set({ passwordHash: await hashPassword(b.next) }).where(eq(users.id, userId));
      await revokeAll(userId); // her cihaz yeni şifreyle tekrar girer
      return {};
    });
    app.post('/account/verify/send', { config }, async (req) => {
      const u = await account((await requireUser(req)).userId);
      await sendCode(u.id, u.email);
      // Yöneticiye bilgi (kod içermez); gönderilemese de kullanıcı etkilenmez.
      void sendMail('pixelforge95@outlook.com', 'Chapp doğrulama talebi',
        `${u.email} e-postalı kullanıcı hesabını doğrulamak istedi.`).catch(() => undefined);
      return {};
    });
    app.post('/account/email', { config }, async (req) => {
      const { userId } = await requireUser(req);
      const b = z.object({ password, email }).parse(req.body);
      await account(userId, b.password);
      if (await db.query.users.findFirst({ where: eq(users.email, b.email) })) fail(409, 'email_or_username_taken');
      await sendCode(userId, b.email);
      return {};
    });
    app.post('/account/verify', { config }, async (req) => {
      const { userId } = await requireUser(req);
      const b = z.object({ code: z.string().trim() }).parse(req.body);
      const raw = await redis.get(`mail:${userId}`);
      if (!raw) return fail(400, 'invalid_code');
      const m = JSON.parse(raw) as { code: string; to: string; tries: number };
      if (m.code !== b.code) {
        if (++m.tries >= 5) await redis.del(`mail:${userId}`);
        else await redis.set(`mail:${userId}`, JSON.stringify(m), 'KEEPTTL');
        return fail(400, 'invalid_code');
      }
      try { await db.update(users).set({ email: m.to, emailVerified: true }).where(eq(users.id, userId)); }
      catch (e) { if (isUnique(e)) fail(409, 'email_or_username_taken'); throw e; }
      await redis.del(`mail:${userId}`);
      return {};
    });
    app.delete('/account', { config }, async (req) => {
      const { userId } = await requireUser(req);
      const b = z.object({ password, username }).parse(req.body);
      const u = await account(userId, b.password);
      if (b.username !== u.username) fail(400, 'invalid_input');
      await revokeAll(userId);
      await db.delete(users).where(eq(users.id, userId));
      return {};
    });
  }

  function routes(app: FastifyInstance) {
    accountRoutes(app);
    const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

    app.post('/auth/register', strict, async (req) => {
      const b = z.object({
        email, username, password: z.string().min(8).max(128), displayName: z.string().trim().min(1).max(50),
      }).parse(req.body);
      try {
        const [user] = await db.insert(users).values({
          email: b.email, username: b.username, displayName: b.displayName, passwordHash: await hashPassword(b.password),
        }).returning();
        return result(user);
      } catch (e) {
        if (isUnique(e)) fail(409, 'email_or_username_taken');
        throw e;
      }
    });

    app.post('/auth/login', strict, async (req) => {
      const b = z.object({ email, password: z.string().max(128) }).parse(req.body);
      const user = await db.query.users.findFirst({ where: eq(users.email, b.email) });
      const ok = user?.passwordHash ? await verifyPassword(b.password, user.passwordHash) : (await hashPassword(b.password), false);
      if (!user || !ok) return fail(401, 'invalid_credentials');
      return result(user);
    });

    app.post('/auth/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      const { refreshToken } = z.object({ refreshToken: z.string() }).parse(req.body);
      const s = await db.query.sessions.findFirst({ where: eq(sessions.tokenHash, sha256(refreshToken)) });
      if (!s || s.revokedAt || s.expiresAt < new Date()) return fail(401, 'invalid_refresh');
      const claimed = await db.update(sessions).set({ rotatedAt: new Date() })
        .where(and(eq(sessions.id, s.id), isNull(sessions.rotatedAt))).returning();
      if (!claimed.length) {
        await revokeFamily(s.familyId); // çalınmış token tekrar kullanıldı
        return fail(401, 'refresh_reused');
      }
      return issue(s.userId, s.familyId);
    });

    app.post('/auth/logout', async (req, reply) => {
      const { refreshToken } = z.object({ refreshToken: z.string() }).parse(req.body);
      const s = await db.query.sessions.findFirst({ where: eq(sessions.tokenHash, sha256(refreshToken)) });
      if (s) await revokeFamily(s.familyId);
      return reply.code(204).send();
    });

    // ---- Google OAuth ----
    const redirectUri = `${config.publicUrl}/auth/google/callback`;

    app.get('/auth/google/start', strict, async (req, reply) => {
      if (!config.google.clientId) fail(503, 'google_not_configured');
      const q = z.object({
        platform: z.enum(['web', 'android', 'desktop']), code_challenge: z.string().regex(challengeRe),
      }).parse(req.query);
      const state = randomToken();
      const verifier = randomToken();
      const nonce = randomToken();
      await redis.set(`oauth:${state}`, JSON.stringify({ ...q, verifier, nonce }), 'EX', 600);
      const url = new URL(config.google.authUrl);
      url.search = new URLSearchParams({
        client_id: config.google.clientId, redirect_uri: redirectUri, response_type: 'code',
        scope: 'openid email profile', state, nonce, code_challenge: sha256(verifier),
        code_challenge_method: 'S256', prompt: 'select_account',
      }).toString();
      return reply.redirect(url.toString());
    });

    let jwks: ReturnType<typeof createRemoteJWKSet>;
    app.get('/auth/google/callback', async (req, reply) => {
      const q = z.object({ state: z.string(), code: z.string().optional(), error: z.string().optional() }).parse(req.query);
      const raw = await redis.getdel(`oauth:${q.state}`);
      if (!raw) return fail(400, 'invalid_state');
      const flow = JSON.parse(raw) as { platform: string; code_challenge: string; verifier: string; nonce: string };
      const back = flow.platform === 'web' ? `${config.webUrl}/` : 'chapp://auth/callback';
      if (!q.code) return reply.redirect(`${back}?error=access_denied`);

      const res = await fetch(config.google.tokenUrl, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code', code: q.code, redirect_uri: redirectUri,
          client_id: config.google.clientId, client_secret: config.google.clientSecret, code_verifier: flow.verifier,
        }),
      });
      if (!res.ok) return reply.redirect(`${back}?error=google_failed`);
      const { id_token } = (await res.json()) as { id_token: string };
      jwks ??= createRemoteJWKSet(new URL(config.google.jwksUrl));
      const { payload } = await jwtVerify(id_token, jwks, {
        issuer: config.google.issuer, audience: config.google.clientId,
      });
      if (payload.nonce !== flow.nonce || payload.email_verified !== true) return reply.redirect(`${back}?error=google_failed`);
      const mail = String(payload.email).toLowerCase();
      const userId = await googleUser(payload.sub!, mail, String(payload.name ?? mail.split('@')[0]).slice(0, 50));
      const code = randomToken();
      await redis.set(`code:${code}`, JSON.stringify({ userId, challenge: flow.code_challenge }), 'EX', 120);
      return reply.redirect(`${back}?code=${code}`);
    });

    app.post('/auth/exchange', strict, async (req) => {
      const b = z.object({ code: z.string(), codeVerifier: z.string().min(43).max(128) }).parse(req.body);
      const raw = await redis.getdel(`code:${b.code}`);
      if (!raw) return fail(400, 'invalid_code');
      const { userId, challenge } = JSON.parse(raw) as { userId: string; challenge: string };
      if (sha256(b.codeVerifier) !== challenge) fail(400, 'invalid_verifier');
      return result((await db.query.users.findFirst({ where: eq(users.id, userId) }))!);
    });

    app.post('/auth/username', strict, async (req) => {
      const b = z.object({ onboardingToken: z.string(), username }).parse(req.body);
      const { payload } = await jwtVerify(b.onboardingToken, key, { algorithms: ['HS256'] })
        .catch(() => fail(401, 'onboarding_expired'));
      if (payload.typ !== 'onboarding') fail(401, 'onboarding_expired');
      try {
        const [user] = await db.update(users).set({ username: b.username })
          .where(and(eq(users.id, payload.sub!), isNull(users.username))).returning();
        if (!user) return fail(409, 'username_already_set');
        return result(user);
      } catch (e) {
        if (isUnique(e)) fail(409, 'username_taken');
        throw e;
      }
    });
  }

  return { routes, requireUser, verifyAccess, me };
}
export type Auth = ReturnType<typeof createAuth>;

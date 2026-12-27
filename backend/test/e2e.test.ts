/** Gerçek PostgreSQL + Redis ile uçtan uca test. Google, yerel sahte sunucuyla taklit edilir. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { io, type Socket } from 'socket.io-client';
import { buildApp } from '../src/app';
import { createDeps, loadConfig, sha256 } from '../src/core';
import { seedStickers } from '../src/seed';

const PORT = 4555, MOCK = 4556;
const base = `http://127.0.0.1:${PORT}`;
const config = loadConfig({
  ...process.env, PORT: String(PORT), PUBLIC_URL: base, WEB_URL: 'http://web.test', JWT_SECRET: 'x'.repeat(40),
  GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's', GOOGLE_AUTH_URL: `http://127.0.0.1:${MOCK}/auth`,
  GOOGLE_TOKEN_URL: `http://127.0.0.1:${MOCK}/token`, GOOGLE_JWKS_URL: `http://127.0.0.1:${MOCK}/jwks`,
  GOOGLE_ISSUER: 'mock', UPLOAD_DIR: '/tmp/chapp-test-uploads', TURN_URLS: 'turn:x:3478', TURN_SECRET: 't',
});

let app: Awaited<ReturnType<typeof buildApp>>;
let nonce = '';
const { privateKey, publicKey } = await generateKeyPair('RS256');
const mock = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/jwks') return res.end(JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), alg: 'RS256' }] }));
  const id_token = await new SignJWT({ email: 'gul@test.dev', email_verified: true, name: 'Gül', nonce })
    .setProtectedHeader({ alg: 'RS256' }).setIssuer('mock').setAudience('cid').setSubject('g-1')
    .setExpirationTime('5m').sign(privateKey);
  res.end(JSON.stringify({ id_token }));
});

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method, redirect: 'manual',
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, location: res.headers.get('location'), body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
}
const register = async (name: string) => (await call('POST', '/auth/register', undefined, {
  email: `${name}@test.dev`, password: 'parola123', username: name, displayName: name,
})).body;

const sockets: Socket[] = [];
function connect(token: string) {
  const s = io(base, { transports: ['websocket'], auth: { token } });
  sockets.push(s);
  return new Promise<Socket>((ok, no) => { s.on('connect', () => ok(s)); s.on('connect_error', no); });
}
const next = (s: Socket, event: string) => new Promise<any>((ok) => s.once(event, ok));

before(async () => {
  const d = createDeps(config);
  await d.pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public');
  await d.redis.flushdb();
  await migrate(d.db, { migrationsFolder: 'drizzle' });
  await seedStickers(d.db);
  await d.pool.end(); d.redis.disconnect();
  mock.listen(MOCK);
  app = await buildApp(config);
  await app.listen({ port: PORT, host: '127.0.0.1' });
});
after(async () => { sockets.forEach((s) => s.disconnect()); await app.close(); mock.close(); });

test('Google akışı: state, PKCE, @username onboarding', async () => {
  const verifier = 'v'.repeat(50);
  const start = await call('GET', `/auth/google/start?platform=desktop&code_challenge=${sha256(verifier)}`);
  assert.equal(start.status, 302);
  const u = new URL(start.location!);
  nonce = u.searchParams.get('nonce')!;
  const cb = await call('GET', `/auth/google/callback?state=${u.searchParams.get('state')}&code=abc`);
  assert.match(cb.location!, /^chapp:\/\/auth\/callback\?code=/);
  const code = new URL(cb.location!).searchParams.get('code')!;
  const ex = await call('POST', '/auth/exchange', undefined, { code, codeVerifier: verifier });
  assert.equal(ex.body.status, 'needs_username');
  assert.equal((await call('POST', '/auth/exchange', undefined, { code, codeVerifier: verifier })).status, 400);
  const done = await call('POST', '/auth/username', undefined, { onboardingToken: ex.body.onboardingToken, username: '@Gul_1' });
  assert.equal(done.body.user.username, 'gul_1');
});

test('refresh rotasyonu: eski token tekrar kullanılırsa oturum iptal', async () => {
  const a = await register('rota');
  const r1 = await call('POST', '/auth/refresh', undefined, { refreshToken: a.refreshToken });
  assert.equal(r1.status, 200);
  assert.equal((await call('POST', '/auth/refresh', undefined, { refreshToken: a.refreshToken })).status, 401);
  assert.equal((await call('POST', '/auth/refresh', undefined, { refreshToken: r1.body.refreshToken })).status, 401);
  assert.equal((await call('GET', '/me', r1.body.accessToken)).status, 401);
});

test('arkadaşlık, mesaj, grup, medya, IDOR, arama', async () => {
  const ali = await register('ali'), veli = await register('veli'), can = await register('can');
  const A = ali.accessToken, V = veli.accessToken, C = can.accessToken;

  assert.equal((await call('POST', '/conversations/direct', A, { userId: veli.user.id })).status, 403);
  assert.equal((await call('POST', '/friends/requests', A, { username: '@veli' })).body.status, 'pending');
  const req = (await call('GET', '/friends/requests', V)).body.incoming[0];
  assert.equal((await call('POST', `/friends/requests/${req.id}`, C, { accept: true })).status, 404);
  assert.equal((await call('POST', `/friends/requests/${req.id}`, V, { accept: true })).status, 204);

  const conv = (await call('POST', '/conversations/direct', A, { userId: veli.user.id })).body.id;
  const sa = await connect(A), sv = await connect(V), sc = await connect(C);

  const incoming = next(sv, 'message:new');
  const sent = await sa.emitWithAck('message:send', { conversationId: conv, clientId: 'client-0001', type: 'text', body: 'selam' });
  assert.equal(sent.ok, true);
  assert.equal((await incoming).body, 'selam');
  const again = await sa.emitWithAck('message:send', { conversationId: conv, clientId: 'client-0001', type: 'text', body: 'selam' });
  assert.equal(again.data.id, sent.data.id);

  // IDOR: yabancı okuyamaz, yazamaz, silemez
  assert.equal((await call('GET', `/conversations/${conv}/messages`, C)).status, 404);
  assert.equal((await call('DELETE', `/messages/${sent.data.id}`, C)).status, 404);
  assert.equal((await call('PATCH', `/messages/${sent.data.id}`, V, { body: 'x' })).status, 404);
  assert.equal((await call('PATCH', `/messages/${sent.data.id}`, A, { body: 'selam!' })).body.body, 'selam!');

  const receipt = next(sa, 'receipt:updated');
  sv.emit('receipt', { conversationId: conv, seq: sent.data.seq, kind: 'read' });
  assert.equal((await receipt).lastReadSeq, sent.data.seq);

  // sesli mesaj: imzalı URL ile yükle, ekle, indir
  const data = Buffer.from('ses-verisi');
  const t = (await call('POST', '/uploads', A, { purpose: 'message', mime: 'audio/webm', size: data.length, durationMs: 1200, waveform: [0.1, 0.9] })).body;
  assert.equal((await call('POST', `/uploads/${t.attachmentId}/complete`, A)).status, 400);
  assert.equal((await fetch(t.uploadUrl + 'x', { method: 'PUT', headers: t.headers, body: data })).status, 403);
  assert.equal((await fetch(t.uploadUrl, { method: 'PUT', headers: t.headers, body: data })).status, 200);
  assert.equal((await call('POST', `/uploads/${t.attachmentId}/complete`, A)).status, 200);
  const voice = await call('POST', `/conversations/${conv}/messages`, A, { clientId: 'client-0002', type: 'voice', attachmentIds: [t.attachmentId] });
  assert.equal(await (await fetch(voice.body.attachments[0].url)).text(), 'ses-verisi');

  // grup: yalnız arkadaşlar
  assert.equal((await call('POST', '/conversations/group', A, { title: 'G', memberIds: [can.user.id] })).status, 403);
  const group = (await call('POST', '/conversations/group', A, { title: 'G', memberIds: [veli.user.id] })).body.id;
  assert.equal((await call('PATCH', `/conversations/${group}`, V, { title: 'H' })).status, 403);
  assert.equal((await call('DELETE', `/conversations/${group}/members/${veli.user.id}`, A)).status, 204);
  assert.equal((await call('GET', `/conversations/${group}/messages`, V)).status, 404);

  // arama
  const ringing = next(sv, 'call:incoming');
  const inv = await sa.emitWithAck('call:invite', { conversationId: conv, kind: 'video' });
  assert.equal(inv.data.status, 'ringing');
  assert.equal((await ringing).id, inv.data.id);
  assert.equal((await sc.emitWithAck('call:accept', { callId: inv.data.id })).ok, false);
  const accepted = next(sa, 'call:updated');
  assert.equal((await sv.emitWithAck('call:accept', { callId: inv.data.id })).data.status, 'accepted');
  assert.equal((await accepted).status, 'accepted');
  const relayed = next(sv, 'rtc:signal');
  sc.emit('rtc:signal', { callId: inv.data.id, signal: { type: 'offer', sdp: 'kotu' } });
  sa.emit('rtc:signal', { callId: inv.data.id, signal: { type: 'offer', sdp: 'iyi' } });
  assert.equal((await relayed).signal.sdp, 'iyi');
  const ended = next(sv, 'call:updated');
  sa.emit('call:end', { callId: inv.data.id });
  assert.equal((await ended).status, 'ended');
  assert.ok((await call('GET', '/calls/ice', A)).body[1].credential);

  // engelleme
  assert.equal((await call('POST', `/blocks/${ali.user.id}`, V)).status, 204);
  assert.equal((await call('POST', `/conversations/${conv}/messages`, A, { clientId: 'client-0003', type: 'text', body: 'x' })).status, 403);
  assert.equal((await call('POST', '/friends/requests', A, { username: 'veli' })).status, 404);
});

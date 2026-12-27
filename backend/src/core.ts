import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Redis } from 'ioredis';
import pg from 'pg';
import * as schema from './schema';

export function loadConfig(e = process.env) {
  const need = (k: string) => {
    const v = e[k];
    if (!v) throw new Error(`Eksik ortam değişkeni: ${k}`);
    return v;
  };
  const jwtSecret = need('JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET en az 32 karakter olmalı');
  return {
    port: Number(e.PORT ?? 4000),
    databaseUrl: need('DATABASE_URL'),
    redisUrl: need('REDIS_URL'),
    jwtSecret,
    publicUrl: (e.PUBLIC_URL ?? 'http://localhost:4000').replace(/\/+$/, ''),
    webUrl: (e.WEB_URL ?? 'http://localhost:3000').replace(/\/+$/, ''),
    corsOrigins: (e.CORS_ORIGINS ?? 'http://localhost:3000,app://chapp').split(','),
    trustProxy: e.TRUST_PROXY === 'true',
    google: {
      clientId: e.GOOGLE_CLIENT_ID ?? '',
      clientSecret: e.GOOGLE_CLIENT_SECRET ?? '',
      authUrl: e.GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: e.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token',
      jwksUrl: e.GOOGLE_JWKS_URL ?? 'https://www.googleapis.com/oauth2/v3/certs',
      issuer: e.GOOGLE_ISSUER ?? 'https://accounts.google.com',
    },
    s3: e.S3_BUCKET
      ? {
          bucket: e.S3_BUCKET,
          region: e.S3_REGION ?? 'auto',
          endpoint: e.S3_ENDPOINT || undefined,
          accessKeyId: need('S3_ACCESS_KEY_ID'),
          secretAccessKey: need('S3_SECRET_ACCESS_KEY'),
        }
      : null,
    uploadDir: e.UPLOAD_DIR ?? './uploads',
    turn: { urls: e.TURN_URLS?.split(',') ?? [], secret: e.TURN_SECRET ?? '' },
    stunUrls: (e.STUN_URLS ?? 'stun:stun.l.google.com:19302').split(','),
    giphyKey: e.GIPHY_API_KEY ?? '',
  };
}
export type Config = ReturnType<typeof loadConfig>;

export function createDeps(config: Config) {
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  const db = drizzle(pool, { schema });
  const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 2 });
  return { config, pool, db, redis };
}
export type Deps = ReturnType<typeof createDeps>;
export type DB = Deps['db'];

export class HttpError extends Error {
  constructor(public statusCode: number, public code: string) {
    super(code);
  }
}
export const fail = (status: number, code: string): never => { throw new HttpError(status, code); };

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (v: string) => createHash('sha256').update(v).digest('base64url');
export const hmac = (secret: string, v: string, alg = 'sha256') => createHmac(alg, secret).update(v).digest('base64url');
export const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const scryptAsync = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(password, salt, 64)).toString('hex')}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  const actual = await scryptAsync(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
}
export const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

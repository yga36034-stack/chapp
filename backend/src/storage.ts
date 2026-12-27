import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { hmac, safeEqual, type Config } from './core';

const TTL = 3600;

export function createStorage(config: Config) {
  if (config.s3) {
    const { bucket, region, endpoint, accessKeyId, secretAccessKey } = config.s3;
    const s3 = new S3Client({
      region, endpoint, forcePathStyle: Boolean(endpoint),
      credentials: { accessKeyId, secretAccessKey },
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
    return {
      local: null,
      uploadUrl: (key: string, mime: string, size: number) =>
        getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mime, ContentLength: size }),
          { expiresIn: 600, signableHeaders: new Set(['content-type', 'content-length']) }),
      downloadUrl: (key: string) => getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: TTL }),
      async size(key: string) {
        try {
          return (await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))).ContentLength ?? null;
        } catch { return null; }
      },
    };
  }
  // Geliştirme ve tek sunucu kurulumu: yerel disk + HMAC imzalı URL
  const sign = (method: string, key: string, exp: number) => hmac(config.jwtSecret, `${method}\n${key}\n${exp}`);
  const url = (method: string, key: string) => {
    // indirme URL'leri saat dilimine yuvarlanır: tarayıcı önbelleği bozulmasın
    const now = Math.floor(Date.now() / 1000);
    const exp = method === 'GET' ? (Math.floor(now / TTL) + 2) * TTL : now + 600;
    return `${config.publicUrl}/files/${key}?exp=${exp}&sig=${sign(method, key, exp)}`;
  };
  const path = (key: string) => join(config.uploadDir, key);
  return {
    local: {
      verify: (method: string, key: string, exp: number, sig: string) =>
        exp > Date.now() / 1000 && safeEqual(sig, sign(method, key, exp)),
      async write(key: string, data: Buffer) {
        await mkdir(dirname(path(key)), { recursive: true });
        await writeFile(path(key), data);
      },
      read: (key: string) => createReadStream(path(key)),
    },
    uploadUrl: async (key: string, _mime: string, _size: number) => url('PUT', key),
    downloadUrl: async (key: string) => url('GET', key),
    async size(key: string) {
      try { return (await stat(path(key))).size; } catch { return null; }
    },
  };
}
export type Storage = ReturnType<typeof createStorage>;

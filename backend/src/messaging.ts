import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Message, SendMessage, UploadTicket } from '../../packages/types/src';
import { fail, type DB } from './core';
import {
  conversationMembers as members, conversations, messageAttachments as attachments, messages, stickers,
} from './schema';
import type { Emit, Social } from './social';
import type { Storage } from './storage';

const MB = 1024 * 1024;
const LIMITS: Record<string, number> = {
  'image/jpeg': 10 * MB, 'image/png': 10 * MB, 'image/webp': 10 * MB, 'image/gif': 10 * MB,
  'video/mp4': 100 * MB, 'video/webm': 100 * MB, 'video/quicktime': 100 * MB,
  'audio/webm': 16 * MB, 'audio/mp4': 16 * MB, 'audio/ogg': 16 * MB, 'audio/mpeg': 16 * MB, 'audio/aac': 16 * MB,
};
export const MAX_UPLOAD = 100 * MB;
const PREFIX: Record<string, string> = { voice: 'audio/', image: 'image/', video: 'video/' };

export const uploadSchema = z.object({
  purpose: z.enum(['message', 'avatar']),
  mime: z.string().refine((m) => m in LIMITS, 'unsupported_type'),
  size: z.number().int().positive(),
  durationMs: z.number().int().min(0).max(3_600_000).optional(),
  waveform: z.array(z.number().min(0).max(1)).max(100).optional(),
  width: z.number().int().positive().max(20000).optional(),
  height: z.number().int().positive().max(20000).optional(),
});

export const sendSchema = z.object({
  clientId: z.string().min(8).max(64),
  type: z.enum(['text', 'voice', 'image', 'video', 'gif', 'sticker']),
  body: z.string().trim().max(4000).optional(),
  replyToId: z.uuid().optional(),
  attachmentIds: z.array(z.uuid()).max(10).optional(),
  stickerId: z.uuid().optional(),
  gifUrl: z.url().refine((u) => /^https:\/\/media\d*\.giphy\.com\//.test(u), 'gif_host').optional(),
});

export function createMessaging(db: DB, storage: Storage, social: Social, emit: Emit, publicUrl: string) {
  async function serialize(rows: (typeof messages.$inferSelect)[]): Promise<Message[]> {
    const live = rows.filter((r) => !r.deletedAt).map((r) => r.id);
    const files = live.length ? await db.select().from(attachments).where(inArray(attachments.messageId, live)) : [];
    return Promise.all(rows.map(async (r) => ({
      id: r.id, seq: r.seq, conversationId: r.conversationId, senderId: r.senderId, clientId: r.clientId,
      type: r.type, body: r.deletedAt ? null : r.body, replyToId: r.replyToId,
      attachments: await Promise.all(files.filter((f) => f.messageId === r.id).map(async (f) => ({
        id: f.id, url: await storage.downloadUrl(f.storageKey), mime: f.mime, size: f.size,
        durationMs: f.durationMs, waveform: f.waveform, width: f.width, height: f.height,
      }))),
      stickerUrl: !r.deletedAt && r.stickerId ? `${publicUrl}/stickers/${r.stickerId}.svg` : null,
      gifUrl: r.deletedAt ? null : r.gifUrl,
      createdAt: r.createdAt.toISOString(),
      editedAt: r.editedAt?.toISOString() ?? null,
      deletedAt: r.deletedAt?.toISOString() ?? null,
    })));
  }

  async function createUpload(me: string, input: z.infer<typeof uploadSchema>): Promise<UploadTicket> {
    if (input.size > LIMITS[input.mime]) fail(413, 'file_too_large');
    if (input.purpose === 'avatar' && !input.mime.startsWith('image/')) fail(400, 'unsupported_type');
    const key = `${me}/${randomUUID()}`;
    const [a] = await db.insert(attachments).values({ ...input, uploaderId: me, storageKey: key }).returning();
    return {
      attachmentId: a.id,
      uploadUrl: await storage.uploadUrl(key, input.mime, input.size),
      headers: { 'content-type': input.mime },
    };
  }

  async function ownUpload(me: string, id: string, purpose: 'message' | 'avatar') {
    const a = await db.query.messageAttachments.findFirst({
      where: and(eq(attachments.id, id), eq(attachments.uploaderId, me), eq(attachments.purpose, purpose)),
    });
    return a ?? fail(404, 'attachment_not_found');
  }

  async function completeUpload(me: string, id: string) {
    const a = await db.query.messageAttachments.findFirst({ where: and(eq(attachments.id, id), eq(attachments.uploaderId, me)) });
    if (!a) return fail(404, 'attachment_not_found');
    if ((await storage.size(a.storageKey)) !== a.size) fail(400, 'upload_incomplete');
    await db.update(attachments).set({ uploaded: true }).where(eq(attachments.id, id));
    return { id };
  }

  async function send(me: string, conversationId: string, input: SendMessage): Promise<Message> {
    const m = sendSchema.parse(input);
    await social.membership(me, conversationId);
    const ids = await social.memberIds(conversationId);
    const conv = (await db.query.conversations.findFirst({ where: eq(conversations.id, conversationId) }))!;
    if (conv.type === 'direct') {
      const other = ids.find((x) => x !== me);
      if (!other || !(await social.areFriends(me, other))) fail(403, 'not_friends');
    }

    const fileIds = [...new Set(m.attachmentIds ?? [])];
    if (m.type === 'text' && !m.body) fail(400, 'empty_message');
    if (PREFIX[m.type] && !fileIds.length) fail(400, 'attachment_required');
    if (!PREFIX[m.type] && fileIds.length) fail(400, 'attachment_not_allowed');
    if (m.type === 'gif' && !m.gifUrl) fail(400, 'empty_message');
    if (m.type === 'sticker') {
      const s = m.stickerId && (await db.query.stickers.findFirst({ where: eq(stickers.id, m.stickerId) }));
      if (!s) fail(400, 'sticker_not_found');
    }
    for (const id of fileIds) {
      const a = await ownUpload(me, id, 'message');
      if (!a.uploaded || a.messageId || !a.mime.startsWith(PREFIX[m.type])) fail(400, 'invalid_attachment');
    }
    if (m.replyToId) {
      const r = await db.query.messages.findFirst({
        where: and(eq(messages.id, m.replyToId), eq(messages.conversationId, conversationId)),
      });
      if (!r) fail(400, 'invalid_reply');
    }

    const row = await db.transaction(async (tx) => {
      // konuşma başına sıralı yazım: seq sırası commit sırasıyla aynı kalır
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${conversationId}))`);
      const [created] = await tx.insert(messages).values({
        conversationId, senderId: me, clientId: m.clientId, type: m.type, body: m.body, replyToId: m.replyToId,
        stickerId: m.type === 'sticker' ? m.stickerId : null, gifUrl: m.type === 'gif' ? m.gifUrl : null,
      }).onConflictDoNothing().returning();
      if (created && fileIds.length) {
        await tx.update(attachments).set({ messageId: created.id })
          .where(and(inArray(attachments.id, fileIds), isNull(attachments.messageId)));
      }
      return created;
    });
    const saved = row ?? (await db.query.messages.findFirst({
      where: and(eq(messages.senderId, me), eq(messages.clientId, m.clientId), eq(messages.conversationId, conversationId)),
    })) ?? fail(409, 'duplicate_client_id');
    const [out] = await serialize([saved]);
    if (row) emit(ids, 'message:new', out);
    return out;
  }

  async function history(me: string, conversationId: string, before?: number) {
    const m = await social.membership(me, conversationId);
    const rows = await db.select().from(messages).where(and(
      eq(messages.conversationId, conversationId), gt(messages.seq, m.joinedSeq),
      before ? lt(messages.seq, before) : undefined,
    )).orderBy(desc(messages.seq)).limit(50);
    return serialize(rows.reverse());
  }

  async function last(conversationId: string, after: number) {
    const rows = await db.select().from(messages)
      .where(and(eq(messages.conversationId, conversationId), gt(messages.seq, after)))
      .orderBy(desc(messages.seq)).limit(1);
    return (await serialize(rows))[0] ?? null;
  }

  async function ownMessage(me: string, id: string) {
    const r = await db.query.messages.findFirst({ where: and(eq(messages.id, id), eq(messages.senderId, me)) });
    if (!r) return fail(404, 'message_not_found');
    await social.membership(me, r.conversationId);
    return r;
  }
  async function publish(row: typeof messages.$inferSelect) {
    const [out] = await serialize([row]);
    emit(await social.memberIds(row.conversationId), 'message:updated', out);
    return out;
  }
  async function edit(me: string, id: string, body: string) {
    const r = await ownMessage(me, id);
    if (r.type !== 'text' || r.deletedAt) fail(400, 'not_editable');
    const [u] = await db.update(messages).set({ body, editedAt: new Date() }).where(eq(messages.id, id)).returning();
    return publish(u);
  }
  async function remove(me: string, id: string) {
    await ownMessage(me, id);
    const [u] = await db.update(messages).set({ body: null, gifUrl: null, deletedAt: new Date() })
      .where(eq(messages.id, id)).returning();
    return publish(u);
  }

  async function receipt(me: string, conversationId: string, seq: number, kind: 'delivered' | 'read') {
    await social.membership(me, conversationId);
    const [{ max }] = await db.select({ max: sql<string>`coalesce(max(${messages.seq}), 0)` })
      .from(messages).where(eq(messages.conversationId, conversationId));
    const value = Math.min(seq, Number(max));
    const [u] = await db.update(members).set({
      lastDeliveredSeq: sql`greatest(${members.lastDeliveredSeq}, ${value})`,
      ...(kind === 'read' ? { lastReadSeq: sql`greatest(${members.lastReadSeq}, ${value})` } : {}),
    }).where(and(eq(members.conversationId, conversationId), eq(members.userId, me))).returning();
    emit(await social.memberIds(conversationId), 'receipt:updated', {
      conversationId, userId: me, lastReadSeq: u.lastReadSeq, lastDeliveredSeq: u.lastDeliveredSeq,
    });
  }

  return { createUpload, completeUpload, ownUpload, send, history, last, edit, remove, receipt };
}
export type Messaging = ReturnType<typeof createMessaging>;

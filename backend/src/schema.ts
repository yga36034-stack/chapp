import { sql } from 'drizzle-orm';
import {
  bigint, bigserial, boolean, check, index, integer, jsonb, pgTable, primaryKey,
  text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const ts = (n: string) => timestamp(n, { withTimezone: true });
const createdAt = () => ts('created_at').notNull().defaultNow();
const userRef = (n: string) => uuid(n).notNull().references(() => users.id, { onDelete: 'cascade' });

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  username: text('username').unique(), // her zaman küçük harf; onboarding bitene kadar null
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash'),
  avatarKey: text('avatar_key'),
  createdAt: createdAt(),
}, (t) => [check('username_format', sql`${t.username} ~ '^[a-z0-9_]{3,20}$'`)]);

export const oauthAccounts = pgTable('oauth_accounts', {
  id: id(),
  userId: userRef('user_id'),
  provider: text('provider').notNull(),
  providerUserId: text('provider_user_id').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('oauth_provider_uid').on(t.provider, t.providerUserId), index('oauth_user').on(t.userId)]);

/** Refresh token rotasyonu: aynı familyId zinciri; eski token tekrar gelirse zincir iptal. */
export const sessions = pgTable('sessions', {
  id: id(),
  userId: userRef('user_id'),
  familyId: uuid('family_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: ts('expires_at').notNull(),
  rotatedAt: ts('rotated_at'),
  revokedAt: ts('revoked_at'),
  createdAt: createdAt(),
}, (t) => [index('sessions_family').on(t.familyId), index('sessions_user').on(t.userId)]);

export const devices = pgTable('devices', {
  id: id(),
  userId: userRef('user_id'),
  platform: text('platform', { enum: ['web', 'android', 'desktop'] }).notNull(),
  pushToken: text('push_token').unique(),
  lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
}, (t) => [index('devices_user').on(t.userId)]);

export const friendRequests = pgTable('friend_requests', {
  id: id(),
  fromId: userRef('from_id'),
  toId: userRef('to_id'),
  status: text('status', { enum: ['pending', 'accepted', 'rejected'] }).notNull().default('pending'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('fr_pending_pair').on(t.fromId, t.toId).where(sql`status = 'pending'`),
  index('fr_to').on(t.toId, t.status),
  check('fr_not_self', sql`${t.fromId} <> ${t.toId}`),
]);

/** Çift başına tek satır: userA < userB. */
export const friendships = pgTable('friendships', {
  userA: userRef('user_a'),
  userB: userRef('user_b'),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.userA, t.userB] }),
  index('friendships_b').on(t.userB),
  check('friendship_order', sql`${t.userA} < ${t.userB}`),
]);

export const blocks = pgTable('blocks', {
  blockerId: userRef('blocker_id'),
  blockedId: userRef('blocked_id'),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] }), index('blocks_blocked').on(t.blockedId)]);

export const conversations = pgTable('conversations', {
  id: id(),
  type: text('type', { enum: ['direct', 'group'] }).notNull(),
  title: text('title'),
  photoKey: text('photo_key'),
  directKey: text('direct_key').unique(), // "küçükId:büyükId"
  createdAt: createdAt(),
});

export const conversationMembers = pgTable('conversation_members', {
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  userId: userRef('user_id'),
  role: text('role', { enum: ['admin', 'member'] }).notNull().default('member'),
  joinedSeq: bigint('joined_seq', { mode: 'number' }).notNull().default(0), // öncesi görünmez
  lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull().default(0),
  lastDeliveredSeq: bigint('last_delivered_seq', { mode: 'number' }).notNull().default(0),
}, (t) => [primaryKey({ columns: [t.conversationId, t.userId] }), index('members_user').on(t.userId)]);

export const stickers = pgTable('stickers', {
  id: id(),
  pack: text('pack').notNull(),
  name: text('name').notNull(),
  svg: text('svg').notNull(),
}, (t) => [uniqueIndex('sticker_pack_name').on(t.pack, t.name)]);

export const messages = pgTable('messages', {
  id: id(),
  seq: bigserial('seq', { mode: 'number' }).notNull(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  senderId: userRef('sender_id'),
  clientId: text('client_id').notNull(), // yeniden denemede çift kayıt olmasın
  type: text('type', { enum: ['text', 'voice', 'image', 'video', 'gif', 'sticker'] }).notNull(),
  body: text('body'),
  replyToId: uuid('reply_to_id'),
  stickerId: uuid('sticker_id').references(() => stickers.id),
  gifUrl: text('gif_url'),
  createdAt: createdAt(),
  editedAt: ts('edited_at'),
  deletedAt: ts('deleted_at'),
}, (t) => [
  uniqueIndex('messages_client').on(t.senderId, t.clientId),
  uniqueIndex('messages_conv_seq').on(t.conversationId, t.seq),
]);

export const messageAttachments = pgTable('message_attachments', {
  id: id(),
  messageId: uuid('message_id').references(() => messages.id, { onDelete: 'cascade' }),
  uploaderId: userRef('uploader_id'),
  purpose: text('purpose', { enum: ['message', 'avatar'] }).notNull(),
  storageKey: text('storage_key').notNull().unique(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  durationMs: integer('duration_ms'),
  waveform: jsonb('waveform').$type<number[]>(),
  width: integer('width'),
  height: integer('height'),
  uploaded: boolean('uploaded').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index('attachments_message').on(t.messageId)]);

export const callSessions = pgTable('call_sessions', {
  id: id(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  callerId: userRef('caller_id'),
  calleeId: userRef('callee_id'),
  kind: text('kind', { enum: ['audio', 'video'] }).notNull(),
  status: text('status', { enum: ['ringing', 'accepted', 'rejected', 'missed', 'ended'] }).notNull().default('ringing'),
  createdAt: createdAt(),
  answeredAt: ts('answered_at'),
  endedAt: ts('ended_at'),
}, (t) => [
  index('calls_callee').on(t.calleeId, t.createdAt),
  index('calls_active').on(t.status).where(sql`status in ('ringing','accepted')`),
]);

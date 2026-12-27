# Mimari ve sözleşmeler

## Varsayımlar
- Tek sunucu ile başlanır; Socket.IO Redis adaptörü hazır olduğundan API yatay büyüyebilir (çalma zaman aşımı DB'den taranır).
- Fastify + Drizzle seçildi (saf JS, ek motor indirmez). Windows için Electron (gerekçe: `apps/desktop/electron-builder.yml`).
- Aramalar 1:1. Grup araması için `call_sessions`'a katılımcı tablosu ve bir SFU (LiveKit, mediasoup) gerekir.
- E-posta doğrulama ve şifre sıfırlama istenmediği için yok. Doğrulanmamış hesaba Google ile girilirse eski şifre ve oturumlar iptal edilir.
- GIF sağlayıcısı GIPHY (anahtar sunucuda kalır).

## Monorepo
| Klasör | İçerik |
|---|---|
| `packages/types` | REST ve soket tipleri (tek kaynak) |
| `packages/api-client` | REST, token yenileme, soket, **arama motoru** (üç platform ortak) |
| `packages/ui-tokens` | renkler, emoji listesi |
| `apps/web` | Next.js statik çıktı |
| `apps/desktop` | Electron kabuğu; web çıktısının aynısını yükler |
| `apps/mobile` | Expo / React Native; ayrı `node_modules` (sürüm çakışmasın) |
| `backend` | Fastify, Socket.IO, Drizzle |

| Fark | Web | Windows | Android |
|---|---|---|---|
| Token deposu | localStorage | safeStorage (DPAPI) | SecureStore |
| OAuth dönüşü | `WEB_URL/?code=` | `chapp://auth/callback` | `chapp://auth/callback` |
| WebRTC | tarayıcı | Chromium | react-native-webrtc |
| Ekran paylaşımı | var | var (birincil ekran / sistem seçicisi) | yalnız izleme |

## Veritabanı
Şema: `backend/src/schema.ts`; SQL: `backend/drizzle/`. İstenen 11 tabloya ek: `sessions` (refresh rotasyonu), `blocks`.
Okundu/iletildi bilgisi mesaj başına satır yerine `conversation_members.last_read_seq / last_delivered_seq` işaretçisidir.

## Google OAuth
1. İstemci PKCE çifti üretir, `GET /auth/google/start?platform&code_challenge` açar.
2. Sunucu Google'a kendi `state`, `nonce`, PKCE değerleriyle yönlendirir.
3. `GET /auth/google/callback` id_token'ı doğrular, 2 dakikalık tek kullanımlık kodla web'e veya `chapp://`'e döner.
4. `POST /auth/exchange {code, codeVerifier}` → oturum **ya da** `needs_username`.
5. `POST /auth/username {onboardingToken, username}` → oturum.

Google Cloud'da tek bir "Web application" istemcisi yeter; gizli anahtar uygulamalara girmez.

## REST
| Uç | İş |
|---|---|
| `POST /auth/register, login, refresh, logout` | oturum (access 15 dk, refresh 30 gün, her kullanımda döner) |
| `GET/PATCH /me` | profil |
| `GET /friends`, `DELETE /friends/:userId` | arkadaşlar |
| `GET/POST /friends/requests`, `POST /friends/requests/:id {accept}` | yalnız `@username` ile davet |
| `GET /blocks`, `POST/DELETE /blocks/:userId` | engelleme |
| `GET /conversations`, `POST /conversations/direct, /group` | konuşmalar |
| `PATCH /conversations/:id`, `POST .../members`, `PATCH/DELETE .../members/:userId` | grup yönetimi |
| `GET/POST /conversations/:id/messages?before=seq` | geçmiş ve gönderme |
| `PATCH/DELETE /messages/:id` | düzenle, sil |
| `POST /uploads`, `POST /uploads/:id/complete` | medya |
| `GET /stickers`, `/gifs?q=`, `/calls/ice`, `POST /devices` | diğer |

Hata gövdesi: `{ "error": "kod" }`.

## WebSocket (Socket.IO, `auth.token`)
İstemci → sunucu: `message:send`(ack), `receipt`, `typing`, `call:invite`(ack), `call:accept`(ack), `call:reject`, `call:end`, `rtc:signal`.
Sunucu → istemci: `message:new`, `message:updated`, `receipt:updated`, `typing`, `conversation:changed`, `friends:changed`, `call:incoming`, `call:updated`, `call:taken`, `rtc:signal`.

## Medya yükleme
`POST /uploads {purpose,mime,size,...}` → imzalı URL'ye `PUT` → `POST /uploads/:id/complete` (boyut doğrulanır) → `attachmentIds` ile mesaj.
Fotoğraf istemcide 1600 px JPEG'e küçültülür. **Video yeniden kodlanmaz**, 100 MB sınırı vardır.

## Arama
`call:invite` → karşıya `call:incoming` → `call:accept` → arayan `offer`, aranan `answer`, iki yön ICE.
Durumlar: `ringing → accepted → ended`, ya da `rejected` / `missed` (30 sn).

## Web yayını
`apps/web/out` statik dosyalardır (nginx, Cloudflare Pages, Netlify). HTTPS şart: tarayıcı kamera ve mikrofonu yalnız HTTPS veya localhost'ta açar.

## Bu sürümde olmayanlar
- Uygulama kapalıyken bildirim/arama çalması (FCM push gönderimi yazılmadı; `devices.push_token` hazır).
- Android'den ekran paylaşımı (ön plan servisi gerekir).
- Grup araması, video sıkıştırma, mobilde grup adı/fotoğrafı ve rol değiştirme, engellenenler listesi (webde var).
- Gönderilmeden kalan yüklemeleri temizleyen görev.

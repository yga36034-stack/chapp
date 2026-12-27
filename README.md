# Chapp

SIM kart istemeyen sohbet ve arama: web, Android (.apk), Windows (.exe).

## En kısa yol (Windows)
1. Docker Desktop açıkken `BASLAT.bat` dosyasına çift tıkla. Web http://localhost:3000 adresinde açılır.
2. Windows uygulaması: kurulum dosyasını çalıştır (sunucu adresi varsayılan olarak bu bilgisayar).
3. APK: projeyi GitHub'a yükle, **Actions → build** bitince `chapp-android` artefaktını indir.

Telefondan bu bilgisayara bağlanmak için `.env` dosyasına `PUBLIC_URL=http://BILGISAYARIN-IP:4000` ekleyip `BASLAT.bat`'ı yeniden çalıştır, uygulamada da aynı adresi yaz (yoksa fotoğraf ve sesli mesajlar açılmaz).

## Komutlar
| İş | Komut |
|---|---|
| Geliştirme (Postgres+Redis hazırken) | `npm ci`, `npm run dev:api`, `npm run dev:web` |
| Test | `DATABASE_URL=... REDIS_URL=... npm test` (veritabanını **siler**, ayrı bir test veritabanı ver) |
| Web | `NEXT_PUBLIC_API_URL=https://api.alan npm run build:web` → `apps/web/out` |
| Exe (Windows'ta) | `npm run build:exe` → `apps/desktop/dist` |
| Exe (Linux, wine'sız) | `npx electron-builder --win --dir` + `makensis build/elle-kurulum.nsi` |
| Apk (Android SDK + JDK 17) | `cd apps/mobile && npm ci && EXPO_PUBLIC_API_URL=https://api.alan npm run apk` |
| Apk (EAS bulutu) | `cd apps/mobile && npx eas-cli build -p android --profile preview` |

Ayrıntılar: [docs/MIMARI.md](docs/MIMARI.md), [docs/GUVENLIK.md](docs/GUVENLIK.md)

# Güvenlik, imzalama, test

## APK imzalama
Secret yoksa CI paketi **debug anahtarıyla** imzalıdır: kurulur ama yayınlanamaz.
```
keytool -genkeypair -v -keystore release.keystore -alias chapp -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.keystore
```
Çıktıyı `ANDROID_KEYSTORE_BASE64`, şifreyi `ANDROID_KEYSTORE_PASSWORD` secret'ı yap. Anahtarı yedekle: kaybolursa güncelleme yayınlanamaz.
`v*` etiketli derlemeler yalnız HTTPS konuşur.

## EXE imzalama
İmzasız kurulumda Windows SmartScreen uyarı gösterir. OV/EV sertifikası ya da Azure Trusted Signing al; `signAndEditExecutable: true` yap,
CI'da `CSC_LINK` ve `CSC_KEY_PASSWORD` ver. Otomatik güncelleme için `electron-builder`'a `publish` ayarı ekle (ör. `-c.publish.provider=github`); imzalamadan açma.

## Uygulanan korumalar
- Her konuşma/mesaj/çağrı erişiminde üyelik kontrolü (IDOR); yabancıya 404.
- Refresh token özetlenerek saklanır, döner; tekrar kullanım tüm zinciri iptal eder.
- Hız sınırı: genel 300/dk, giriş-kayıt 10/dk, davet 20/dk, soket 200 olay/10 sn.
- Engellenen kişiye davet "kullanıcı yok" yanıtı verir.
- İmzalı yükleme URL'leri, MIME beyaz listesi, `nosniff`; loglarda sorgu dizesi yok.
- Electron: sandbox, contextIsolation, IPC kaynak kontrolü. TURN: kısa ömürlü kimlik, özel ağlar kapalı.

## Bilinen riskler
- Uçtan uca şifreleme **yok**: sunucu mesajları okuyabilir.
- Webde token localStorage'da (XSS olursa çalınabilir); yayında CSP başlığı ekle.
- `chapp://` başka uygulamaca da kaydedilebilir; PKCE kodun çalınmasını işe yaramaz kılar.
- Ortak gruptaki engellenen kişiler grupta birbirini görmeye devam eder.
- Yüklenen dosyanın içeriği taranmaz; yalnız beyan edilen tür ve boyut denetlenir.

## Test listesi
| Test | Durum |
|---|---|
| Google akışı (sahte Google), refresh tekrar kullanımı, IDOR, mesaj, sesli mesaj, grup, arama sinyali, engelleme | `backend/test/e2e.test.ts` |
| Web: kayıt, davet, mesaj, okundu, sesli mesaj, sesli/görüntülü arama | iki Chromium ile elle betiklendi (aynı makine) |
| Gerçek Google istemcisiyle giriş (web, exe, apk) | yapılacak |
| Android ve Windows'ta gerçek cihaz denemesi | yapılacak |
| NAT: iki farklı ağ (Wi-Fi + mobil veri), STUN ile | yapılacak |
| TURN zorla: `iceTransportPolicy: 'relay'` ile arama; `turnutils_uclient` | yapılacak |
| UDP engelli ağda `?transport=tcp` | yapılacak |
| S3 ile yükleme (CORS'ta PUT ve GET izni ver) | yapılacak |

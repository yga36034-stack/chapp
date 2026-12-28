// Yeni sürümde: BUILD ve version.json içindeki "build" birlikte artırılır.
const BUILD = 2;
const URL_ = 'https://raw.githubusercontent.com/yga36034-stack/chapp/main/version.json';

/** Yalnızca Windows uygulamasında sorar; web sitesi zaten günceldir. */
export async function checkUpdate() {
  if (location.protocol !== 'app:') return;
  try {
    const v = await (await fetch(`${URL_}?t=${Date.now()}`)).json();
    if (v.build > BUILD && confirm('Chapp’in yeni sürümü hazır. İndirilsin mi?')) window.open(v.exe);
  } catch { /* internet yok: sessizce geç */ }
}

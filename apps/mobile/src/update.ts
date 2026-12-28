import { Alert, Linking } from 'react-native';

// Yeni sürümde: BUILD ve version.json içindeki "build" birlikte artırılır.
const BUILD = 2;
const URL_ = 'https://raw.githubusercontent.com/yga36034-stack/chapp/main/version.json';

export async function checkUpdate() {
  try {
    const v = await (await fetch(`${URL_}?t=${Date.now()}`)).json();
    if (v.build > BUILD) Alert.alert('Güncelleme var', 'Chapp’in yeni sürümü hazır.', [
      { text: 'Sonra' }, { text: 'İndir', onPress: () => void Linking.openURL(v.apk) },
    ]);
  } catch { /* internet yok: sessizce geç */ }
}

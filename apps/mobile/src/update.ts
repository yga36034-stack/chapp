import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Alert, Linking } from 'react-native';

// Yeni sürümde: BUILD ve version.json içindeki "build" birlikte artırılır.
const BUILD = 3;
const URL_ = 'https://raw.githubusercontent.com/yga36034-stack/chapp/main/version.json';

/** APK'yı uygulama içinde indirir ve Android'in kurulum penceresini açar. */
async function install(url: string) {
  try {
    Alert.alert('İndiriliyor', 'Bitince kurulum penceresi açılacak.');
    const { uri } = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}chapp.apk`);
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: await FileSystem.getContentUriAsync(uri), type: 'application/vnd.android.package-archive', flags: 1,
    });
  } catch { void Linking.openURL(url); } // olmazsa tarayıcıdan indir
}

export async function checkUpdate() {
  try {
    const v = await (await fetch(`${URL_}?t=${Date.now()}`)).json();
    if (v.build > BUILD) Alert.alert('Güncelleme var', 'Chapp’in yeni sürümü hazır.', [
      { text: 'Sonra' }, { text: 'Güncelle', onPress: () => void install(v.apk) },
    ]);
  } catch { /* internet yok: sessizce geç */ }
}

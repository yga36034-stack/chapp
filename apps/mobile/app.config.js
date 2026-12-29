// CHAPP_PRODUCTION=1 ile derlenen paket yalnızca HTTPS konuşur.
module.exports = {
  expo: {
    name: 'Chapp', slug: 'chapp', version: '1.0.0', scheme: 'chapp', orientation: 'portrait',
    icon: './assets/icon.png', userInterfaceStyle: 'dark',
    android: {
      package: 'app.chapp.mobile', versionCode: 3,
      permissions: ['INTERNET', 'CAMERA', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'POST_NOTIFICATIONS', 'REQUEST_INSTALL_PACKAGES'],
    },
    extra: { apiUrl: process.env.EXPO_PUBLIC_API_URL || '' },
    plugins: [
      'expo-secure-store', 'expo-web-browser', 'expo-audio', 'expo-video',
      ['expo-image-picker', { cameraPermission: 'Fotoğraf çekmek için', microphonePermission: 'Video için' }],
      ['@config-plugins/react-native-webrtc', { cameraPermission: 'Görüntülü arama için', microphonePermission: 'Sesli arama için' }],
      ['expo-build-properties', { android: { usesCleartextTraffic: process.env.CHAPP_PRODUCTION !== '1' } }],
    ],
  },
};

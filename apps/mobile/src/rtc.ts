import { MediaStream, RTCPeerConnection, mediaDevices } from 'react-native-webrtc';
import type { RtcAdapter } from '../../../packages/api-client/src';

// Ekran paylaşımı Android'de ön plan servisi ister; bu sürümde yalnız alınır, gönderilmez.
export const nativeRtc: RtcAdapter = {
  createPeer: (config) => new RTCPeerConnection(config),
  getUserMedia: (c) => mediaDevices.getUserMedia(c),
  createStream: () => new MediaStream(undefined),
};

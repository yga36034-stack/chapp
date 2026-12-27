import type { RtcAdapter } from '../../../packages/api-client/src';

export const browserRtc: RtcAdapter = {
  createPeer: (config) => new RTCPeerConnection(config),
  getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
  getDisplayMedia: () => navigator.mediaDevices.getDisplayMedia({ video: true }),
  createStream: () => new MediaStream(),
};

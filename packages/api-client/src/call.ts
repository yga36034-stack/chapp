/**
 * Platformdan bağımsız 1:1 arama motoru. Web/Electron tarayıcının WebRTC'sini,
 * Android react-native-webrtc'yi RtcAdapter ile verir.
 * Ses ve görüntü kanalları baştan açılır; kamera/ekran replaceTrack ile
 * yeniden pazarlık gerektirmeden değişir.
 */
import type { Ack, Call, CallKind, Signal } from '../../types/src';
import type { ChappClient, ChappSocket } from './index';

/* WebRTC tipleri iki platformda farklı olduğundan burada bilerek gevşek. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface RtcAdapter {
  createPeer(config: { iceServers: any[] }): any;
  getUserMedia(constraints: { audio: boolean; video: boolean }): Promise<any>;
  getDisplayMedia?(): Promise<any>;
  createStream(): any;
}

export interface CallState {
  call: Call | null;
  incoming: boolean;
  local: any;
  remote: any;
  muted: boolean;
  cameraOff: boolean;
  sharing: boolean;
  connection: string;
  error: string | null;
}

const idle: CallState = {
  call: null, incoming: false, local: null, remote: null,
  muted: false, cameraOff: false, sharing: false, connection: 'new', error: null,
};

export function createCallEngine(client: ChappClient, socket: ChappSocket, rtc: RtcAdapter, onChange: (s: CallState) => void) {
  let state: CallState = { ...idle };
  let pc: any = null;
  let screen: any = null;
  let pending: Signal[] = [];
  let busy = false;

  const set = (patch: Partial<CallState>) => { state = { ...state, ...patch }; onChange(state); };

  function cleanup(error: string | null = null) {
    state.local?.getTracks().forEach((t: any) => t.stop());
    screen?.getTracks().forEach((t: any) => t.stop());
    pc?.close();
    pc = null; screen = null; pending = []; busy = false;
    set({ ...idle, error });
  }

  const videoSender = () => pc?.getTransceivers()[1]?.sender;

  async function media(kind: CallKind) {
    const local = await rtc.getUserMedia({ audio: true, video: kind === 'video' });
    set({ local, cameraOff: kind !== 'video' });
    return local;
  }

  async function buildPeer(callId: string) {
    const iceServers = await client.iceServers();
    pc = rtc.createPeer({ iceServers });
    const remote = rtc.createStream();
    pc.addEventListener('icecandidate', (e: any) => {
      if (e.candidate) socket.emit('rtc:signal', { callId, signal: { type: 'candidate', candidate: e.candidate.toJSON() } });
    });
    pc.addEventListener('track', (e: any) => {
      remote.addTrack(e.track);
      set({ remote });
    });
    pc.addEventListener('connectionstatechange', () => {
      set({ connection: pc?.connectionState ?? 'closed' });
      if (pc?.connectionState === 'failed') hangup('connection_failed');
    });
  }

  async function applySignal(callId: string, signal: Signal) {
    if (signal.type === 'candidate') {
      if (!pc?.remoteDescription) { pending.push(signal); return; }
      await pc.addIceCandidate(signal.candidate);
      return;
    }
    await pc.setRemoteDescription({ type: signal.type, sdp: signal.sdp });
    if (signal.type === 'offer') {
      const [audio, video] = pc.getTransceivers();
      audio.direction = 'sendrecv';
      video.direction = 'sendrecv';
      await audio.sender.replaceTrack(state.local.getAudioTracks()[0]);
      await video.sender.replaceTrack(state.local.getVideoTracks()[0] ?? null);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('rtc:signal', { callId, signal: { type: 'answer', sdp: answer.sdp } });
    }
    for (const s of pending.splice(0)) await applySignal(callId, s);
  }

  // Sinyaller sırayla işlenmeli; aksi halde adaylar tekliften önce uygulanabilir.
  let chain: Promise<void> = Promise.resolve();
  socket.on('rtc:signal', ({ callId, signal }) => {
    if (callId !== state.call?.id) return;
    if (!pc) { pending.push(signal); return; }
    chain = chain.then(() => applySignal(callId, signal)).catch(() => hangup('signal_failed'));
  });

  socket.on('call:incoming', (call) => {
    if (busy) return;
    busy = true;
    set({ ...idle, call, incoming: true });
  });
  socket.on('call:taken', ({ callId }) => {
    if (callId === state.call?.id && state.incoming) cleanup();
  });
  socket.on('call:updated', async (call) => {
    if (call.id !== state.call?.id) return;
    if (call.status === 'accepted') {
      set({ call });
      if (!state.incoming) {
        // arayan taraf: teklifi karşı taraf kabul edince gönderir
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('rtc:signal', { callId: call.id, signal: { type: 'offer', sdp: offer.sdp } });
        } catch { hangup('offer_failed'); }
      }
    } else if (call.status !== 'ringing') {
      cleanup(call.status);
    }
  });
  socket.on('disconnect', () => { if (state.call) cleanup('disconnected'); });

  const emitAck = (event: 'call:invite' | 'call:accept', payload: any) =>
    new Promise<Call>((resolve, reject) => {
      (socket.timeout(10_000) as any).emit(event, payload, (err: Error | null, r: Ack<Call>) => {
        if (err) reject(new Error('timeout'));
        else if (r.ok) resolve(r.data);
        else reject(new Error(r.error));
      });
    });

  async function start(conversationId: string, kind: CallKind) {
    if (busy) return;
    busy = true;
    try {
      const local = await media(kind);
      const call = await emitAck('call:invite', { conversationId, kind });
      set({ call, incoming: false });
      await buildPeer(call.id);
      pc.addTransceiver(local.getAudioTracks()[0], { direction: 'sendrecv', streams: [local] });
      pc.addTransceiver(local.getVideoTracks()[0] ?? 'video', { direction: 'sendrecv', streams: [local] });
    } catch (e) {
      if (state.call) socket.emit('call:end', { callId: state.call.id });
      cleanup((e as Error).message);
    }
  }

  async function accept() {
    const call = state.call;
    if (!call || !state.incoming) return;
    try {
      await media(call.kind);
      await buildPeer(call.id);
      set({ call: await emitAck('call:accept', { callId: call.id }) });
    } catch (e) {
      socket.emit('call:reject', { callId: call.id });
      cleanup((e as Error).message);
    }
  }

  function hangup(reason: string | null = null) {
    const call = state.call;
    if (call) socket.emit(state.incoming && call.status === 'ringing' ? 'call:reject' : 'call:end', { callId: call.id });
    cleanup(reason);
  }

  return {
    start,
    accept,
    hangup: () => hangup(),
    dismissError: () => set({ error: null }),
    toggleMute() {
      const muted = !state.muted;
      state.local?.getAudioTracks().forEach((t: any) => { t.enabled = !muted; });
      set({ muted });
    },
    async toggleCamera() {
      let track = state.local?.getVideoTracks()[0];
      if (!track) {
        const cam = await rtc.getUserMedia({ audio: false, video: true });
        track = cam.getVideoTracks()[0];
        state.local.addTrack(track);
        if (!state.sharing) await videoSender()?.replaceTrack(track);
        set({ cameraOff: false });
        return;
      }
      track.enabled = state.cameraOff;
      set({ cameraOff: !state.cameraOff });
    },
    async toggleScreen() {
      if (!rtc.getDisplayMedia || !pc) return;
      const stop = async () => {
        screen?.getTracks().forEach((t: any) => t.stop());
        screen = null;
        await videoSender()?.replaceTrack(state.local?.getVideoTracks()[0] ?? null);
        set({ sharing: false });
      };
      if (state.sharing) return stop();
      try {
        screen = await rtc.getDisplayMedia();
        const track = screen.getVideoTracks()[0];
        track.addEventListener('ended', stop);
        await videoSender()?.replaceTrack(track);
        set({ sharing: true });
      } catch { /* kullanıcı vazgeçti */ }
    },
  };
}
export type CallEngine = ReturnType<typeof createCallEngine>;

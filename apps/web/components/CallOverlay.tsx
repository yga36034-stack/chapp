'use client';
import { useEffect, useRef } from 'react';
import type { CallEngine, CallState } from '../../../packages/api-client/src';
import { errorText } from '../lib/client';

function Video({ stream, muted, className }: { stream: MediaStream | null; muted?: boolean; className: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    if (stream) void ref.current.play().catch(() => undefined);
  });
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

export function CallOverlay({ state, engine }: { state: CallState; engine: CallEngine }) {
  const { call, incoming, error } = state;
  if (!call) {
    if (!error) return null;
    return <button role="alert" className="fixed bottom-20 right-4 rounded-lg bg-raised p-3" onClick={engine.dismissError}>{errorText(error)} ✕</button>;
  }
  const ringing = call.status === 'ringing';
  return (
    <div role="dialog" aria-label="Arama" className="fixed inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-bg p-4">
      <p className="text-lg">
        {incoming && ringing ? `${call.caller.displayName} ${call.kind === 'video' ? 'görüntülü' : 'sesli'} arıyor`
          : ringing ? 'Çalıyor…' : state.connection === 'connected' ? 'Görüşme' : 'Bağlanıyor…'}
      </p>
      <Video stream={state.remote} className="max-h-[60vh] w-full max-w-3xl rounded-xl bg-panel" />
      <Video stream={state.local} muted className="w-40 rounded-lg bg-panel" />
      <div className="flex flex-wrap justify-center gap-2">
        {incoming && ringing ? (
          <button className="btn !bg-ok" onClick={() => void engine.accept()}>Aç</button>
        ) : (<>
          <button className="btn2" onClick={engine.toggleMute}>{state.muted ? 'Mikrofonu aç' : 'Sustur'}</button>
          <button className="btn2" onClick={() => void engine.toggleCamera()}>{state.cameraOff ? 'Kamerayı aç' : 'Kamerayı kapat'}</button>
          <button className="btn2" onClick={() => void engine.toggleScreen()}>{state.sharing ? 'Paylaşımı durdur' : 'Ekran paylaş'}</button>
        </>)}
        <button className="btn !bg-danger" onClick={engine.hangup}>{incoming && ringing ? 'Reddet' : 'Kapat'}</button>
      </div>
    </div>
  );
}

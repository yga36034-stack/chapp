'use client';
/** Fotoğrafı en fazla `max` piksele küçültüp JPEG'e çevirir. */
export async function prepareImage(file: File, max = 1600) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('image_failed'))), 'image/jpeg', 0.82));
  return { blob, width: canvas.width, height: canvas.height };
}

export async function recordVoice() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m))!;
  const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
  const chunks: Blob[] = [];
  const levels: number[] = [];
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const sample = setInterval(() => {
    analyser.getByteTimeDomainData(buf);
    levels.push(Math.min(1, buf.reduce((max, v) => Math.max(max, Math.abs(v - 128)), 0) / 96));
  }, 100);
  rec.ondataavailable = (e) => chunks.push(e.data);
  const started = Date.now();
  rec.start();
  const release = () => { clearInterval(sample); stream.getTracks().forEach((t) => t.stop()); void ctx.close(); };
  return {
    cancel() { rec.stop(); release(); },
    stop: () => new Promise<{ blob: Blob; durationMs: number; waveform: number[] }>((ok) => {
      rec.onstop = () => {
        const bars = Math.min(40, levels.length);
        const waveform = Array.from({ length: bars }, (_, i) => levels[Math.floor((i * levels.length) / bars)]);
        ok({ blob: new Blob(chunks, { type: mime }), durationMs: Date.now() - started, waveform });
      };
      rec.stop();
      release();
    }),
  };
}

'use client';
import { useEffect, useRef, useState } from 'react';
import type { ChappClient, ChappSocket } from '../../../packages/api-client/src';
import type { Gif, Message, SendMessage, Sticker } from '../../../packages/types/src';
import { EMOJIS } from '../../../packages/ui-tokens/src';
import { prepareImage, recordVoice } from '../lib/media';

interface Props {
  client: ChappClient; socket: ChappSocket; conversationId: string;
  reply: Message | null; editing: Message | null; clear(): void; report(e: unknown): void;
}
type Panel = 'emoji' | 'sticker' | 'gif' | null;

export function Composer({ client, socket, conversationId, reply, editing, clear, report }: Props) {
  const [text, setText] = useState('');
  const [panel, setPanel] = useState<Panel>(null);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<Awaited<ReturnType<typeof recordVoice>> | null>(null);
  const lastTyping = useRef(0);
  const recRef = useRef(recording);
  recRef.current = recording;

  useEffect(() => { setText(editing?.body ?? ''); }, [editing]);
  useEffect(() => () => recRef.current?.cancel(), []);

  const send = async (m: Omit<SendMessage, 'clientId'>) => {
    await client.send(conversationId, { ...m, clientId: crypto.randomUUID(), replyToId: reply?.id });
    clear();
  };
  const work = (fn: () => Promise<unknown>) => { setBusy(true); fn().catch(report).finally(() => setBusy(false)); };

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    work(async () => {
      if (editing) { await client.editMessage(editing.id, body); clear(); }
      else await send({ type: 'text', body });
      setText('');
    });
  };
  const sendFile = (file: File) => work(async () => {
    if (file.type.startsWith('video/')) {
      const id = await client.upload({ purpose: 'message', mime: file.type, size: file.size }, file);
      return send({ type: 'video', attachmentIds: [id] });
    }
    const gif = file.type === 'image/gif';
    const img = gif ? { blob: file as Blob, width: undefined, height: undefined } : await prepareImage(file);
    const id = await client.upload({ purpose: 'message', mime: img.blob.type, size: img.blob.size, width: img.width, height: img.height }, img.blob);
    return send({ type: 'image', attachmentIds: [id] });
  });
  const voice = async () => {
    if (!recording) return recordVoice().then(setRecording).catch(report);
    setRecording(null);
    work(async () => {
      const r = await recording.stop();
      const id = await client.upload({ purpose: 'message', mime: r.blob.type, size: r.blob.size, durationMs: r.durationMs, waveform: r.waveform }, r.blob);
      await send({ type: 'voice', attachmentIds: [id] });
    });
  };
  const toggle = (p: Panel) => {
    setPanel(panel === p ? null : p);
    if (p === 'sticker') client.stickers().then(setStickers).catch(report);
    if (p === 'gif') client.gifs('').then(setGifs).catch(report);
  };

  return (
    <footer className="border-t border-line bg-panel p-2">
      {(reply || editing) && (
        <p className="flex justify-between px-1 pb-1 text-sm text-muted">
          <span className="truncate">{editing ? 'Düzenleniyor' : `Yanıt: ${reply!.body ?? 'medya'}`}</span>
          <button onClick={() => { clear(); setText(''); }} aria-label="Vazgeç">✕</button></p>
      )}
      {panel === 'emoji' && <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto pb-2 text-2xl">
        {EMOJIS.map((e) => <button key={e} onClick={() => setText((t) => t + e)}>{e}</button>)}</div>}
      {panel === 'sticker' && <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto pb-2">
        {stickers.map((s) => <button key={s.id} onClick={() => { setPanel(null); work(() => send({ type: 'sticker', stickerId: s.id })); }}>
          <img src={s.url} alt={s.name} className="h-16 w-16" /></button>)}</div>}
      {panel === 'gif' && <div className="pb-2">
        <input className="input mb-2" placeholder="GIF ara (GIPHY)" aria-label="GIF ara" onKeyDown={(e) => {
          if (e.key === 'Enter') client.gifs(e.currentTarget.value).then(setGifs).catch(report);
        }} />
        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
          {gifs.map((g) => <button key={g.id} onClick={() => { setPanel(null); work(() => send({ type: 'gif', gifUrl: g.url })); }}>
            <img src={g.previewUrl} alt="GIF" className="h-20" /></button>)}</div></div>}
      <div className="flex items-end gap-1">
        <button className="btn2" onClick={() => toggle('emoji')} aria-label="Emoji">😊</button>
        <button className="btn2" onClick={() => toggle('sticker')} aria-label="Çıkartma">⭐</button>
        <button className="btn2" onClick={() => toggle('gif')}>GIF</button>
        <label className="btn2 cursor-pointer" aria-label="Fotoğraf veya video">📎
          <input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) sendFile(f); }} /></label>
        <textarea className="input min-w-0 resize-none" rows={1} value={text} aria-label="Mesaj" placeholder="Mesaj yaz"
          onChange={(e) => {
            setText(e.target.value);
            if (Date.now() - lastTyping.current > 2000) { lastTyping.current = Date.now(); socket.emit('typing', { conversationId }); }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
        <button className={recording ? 'btn !bg-danger' : 'btn2'} onClick={voice} aria-label="Sesli mesaj">{recording ? '⏹' : '🎤'}</button>
        <button className="btn" disabled={busy} onClick={submit}>{busy ? '…' : 'Gönder'}</button>
      </div>
    </footer>
  );
}

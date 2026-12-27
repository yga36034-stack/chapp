'use client';
import { useState } from 'react';
import type { ChappClient } from '../../../packages/api-client/src';
import type { Conversation, Me, User } from '../../../packages/types/src';
import { prepareImage } from '../lib/media';

interface Props {
  client: ChappClient; conv: Conversation; me: Me; friends: User[];
  reload(): void; report(e: unknown): void; onLeft(): void;
}
export function GroupPanel({ client, conv, me, friends, reload, report, onLeft }: Props) {
  const admin = conv.members.find((m) => m.id === me.id)?.role === 'admin';
  const [title, setTitle] = useState(conv.title ?? '');
  const act = (p: Promise<unknown>) => p.then(reload).catch(report);
  const photo = async (file: File) => {
    const img = await prepareImage(file, 512);
    const id = await client.upload({ purpose: 'avatar', mime: img.blob.type, size: img.blob.size }, img.blob);
    await client.updateGroup(conv.id, { photoAttachmentId: id });
  };
  return (
    <div className="max-h-64 space-y-2 overflow-y-auto border-b border-line bg-panel p-3 text-sm">
      {admin && (
        <div className="flex flex-wrap gap-2">
          <input className="input !w-48" aria-label="Grup adı" value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className="btn2" onClick={() => act(client.updateGroup(conv.id, { title }))}>Adı kaydet</button>
          <label className="btn2">Fotoğraf<input type="file" accept="image/*" hidden
            onChange={(e) => e.target.files?.[0] && act(photo(e.target.files[0]))} /></label>
        </div>
      )}
      {conv.members.map((m) => (
        <div key={m.id} className="flex items-center gap-2">
          <span className="flex-1">{m.displayName} {m.role === 'admin' && <span className="text-accent">yönetici</span>}</span>
          {admin && m.id !== me.id && (<>
            <button className="btn2" onClick={() => act(client.setRole(conv.id, m.id, m.role === 'admin' ? 'member' : 'admin'))}>
              {m.role === 'admin' ? 'Yöneticiliği al' : 'Yönetici yap'}</button>
            <button className="btn2" onClick={() => act(client.removeMember(conv.id, m.id))}>Çıkar</button>
          </>)}
        </div>
      ))}
      {admin && friends.filter((f) => !conv.members.some((m) => m.id === f.id)).map((f) => (
        <button key={f.id} className="btn2 mr-2" onClick={() => act(client.addMembers(conv.id, [f.id]))}>+ {f.displayName}</button>
      ))}
      <button className="block text-danger" onClick={() => client.removeMember(conv.id, me.id).then(() => { onLeft(); reload(); }).catch(report)}>Gruptan ayrıl</button>
    </div>
  );
}

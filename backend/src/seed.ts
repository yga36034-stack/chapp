import type { DB } from './core';
import { stickers } from './schema';

const face = (bg: string, mouth: string, eyes = '<circle cx="44" cy="50" r="6"/><circle cx="84" cy="50" r="6"/>') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="56" fill="${bg}"/><g fill="#1b1b2b">${eyes}</g>${mouth}</svg>`;
const line = (d: string) => `<path d="${d}" fill="none" stroke="#1b1b2b" stroke-width="7" stroke-linecap="round"/>`;

const PACK = [
  ['mutlu', face('#ffd166', line('M40 80 Q64 104 88 80'))],
  ['uzgun', face('#8ecae6', line('M40 92 Q64 70 88 92'))],
  ['saskin', face('#f4a261', '<circle cx="64" cy="88" r="13" fill="#1b1b2b"/>')],
  ['goz-kirpan', face('#90dbb4', line('M40 80 Q64 104 88 80'), `<circle cx="44" cy="50" r="6"/>${line('M74 50 L94 50')}`)],
  ['sakin', face('#cdb4db', line('M46 86 L82 86'))],
] as const;

export async function seedStickers(db: DB) {
  await db.insert(stickers).values(PACK.map(([name, svg]) => ({ pack: 'Yüzler', name, svg }))).onConflictDoNothing();
}

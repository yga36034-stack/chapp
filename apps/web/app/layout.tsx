import './globals.css';
import type { ReactNode } from 'react';

export const metadata = { title: 'Chapp' };
export const viewport = { width: 'device-width', initialScale: 1 };

export default function Layout({ children }: { children: ReactNode }) {
  return (<html lang="tr"><body>{children}</body></html>);
}

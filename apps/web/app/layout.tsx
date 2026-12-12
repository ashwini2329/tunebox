import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PlayerProvider } from '../components/player';
import { ToastProvider } from '../components/toast';
import './globals.css';

export const viewport = { themeColor: '#0b0716' };

export const metadata: Metadata = { title: 'Tunebox', description: 'Stream, like and discover music' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>
          <PlayerProvider>{children}</PlayerProvider>
        </ToastProvider>
      </body>
    </html>
  );
}

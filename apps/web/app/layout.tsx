import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PlayerProvider } from '../components/player';
import './globals.css';

export const metadata: Metadata = { title: 'Tunebox', description: 'A music streaming portfolio project' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <PlayerProvider>{children}</PlayerProvider>
      </body>
    </html>
  );
}

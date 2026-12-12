'use client';

import type { ReactNode } from 'react';
import { AppShell } from '../../components/app-shell';
import { Welcome } from '../../components/welcome';

/** One shell for every signed-in page, so the sidebar and search stay put while pages change. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell signedOut={<Welcome />}>{children}</AppShell>;
}

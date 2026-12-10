'use client';

import Link from 'next/link';
import { AppShell } from '../components/app-shell';
import { Library } from '../components/library';

const welcome = (
  <main>
    <div className="card">
      <h1>Tunebox</h1>
      <p>Stream your music from anywhere.</p>
      <Link className="button" href="/sign-up">
        Create an account
      </Link>
      <p>
        Already have one? <Link href="/sign-in">Sign in</Link>
      </p>
    </div>
  </main>
);

export default function HomePage() {
  return (
    <AppShell signedOut={welcome}>
      <Library />
    </AppShell>
  );
}

'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { currentUser, post, User } from '../lib/api';
import { flush } from '../lib/events';
import { usePlayer } from './player';
import { SearchBox } from './search-box';

const PAGES = [
  { href: '/', label: 'Home' },
  { href: '/tracks', label: 'All tracks' },
  { href: '/liked', label: 'Liked' },
  { href: '/playlists', label: 'Playlists' },
  { href: '/history', label: 'Recently played' },
  { href: '/queue', label: 'Queue' },
];

/** Header and navigation for signed-in pages. `signedOut` replaces them for visitors. */
export function AppShell({ children, signedOut }: { children: ReactNode; signedOut?: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { restore, reset } = usePlayer();
  // undefined: still loading, null: signed out
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [error, setError] = useState('');

  useEffect(() => {
    currentUser()
      .then(setUser)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (user) restore();
    if (user !== null) return;
    // The session may have expired: do not carry this queue into the next sign-in
    reset();
    if (!signedOut) router.replace('/sign-in');
  }, [user, restore, reset, router, signedOut]);

  async function signOut() {
    try {
      // Listens that are still waiting belong to this account
      await flush();
      await post('/auth/logout');
      reset();
      setUser(null);
      router.push('/');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (user === null && signedOut) return signedOut;

  return (
    <main className="wide">
      <div className="library">
        <header>
          <div>
            <h1>Tunebox</h1>
            {user && <p>Signed in as {user.displayName}</p>}
          </div>
          {user && (
            <div className="actions">
              <Link className="button" href="/upload">
                Upload
              </Link>
              <button className="quiet" onClick={signOut}>
                Sign out
              </button>
            </div>
          )}
        </header>
        {user && <SearchBox />}
        {user && (
          <nav>
            {PAGES.map((page) => (
              <Link
                key={page.href}
                href={page.href}
                aria-current={(page.href === '/' ? pathname === '/' : pathname.startsWith(page.href)) ? 'page' : undefined}
              >
                {page.label}
              </Link>
            ))}
          </nav>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {user ? children : !error && <p>Loading…</p>}
      </div>
    </main>
  );
}

'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { currentUser, post, User } from '../lib/api';
import { flush } from '../lib/events';
import { Cover } from './cover';
import { DiscIcon, HeartIcon, HomeIcon, ListIcon, QueueIcon, ClockIcon, SignOutIcon, UploadIcon } from './icons';
import { Logo } from './logo';
import { usePlayer } from './player';
import { SearchBox } from './search-box';

const PAGES = [
  { href: '/', label: 'Home', icon: HomeIcon, className: undefined },
  { href: '/tracks', label: 'Browse', icon: DiscIcon, className: 'extra' },
  { href: '/liked', label: 'Liked', icon: HeartIcon, className: undefined },
  { href: '/playlists', label: 'Playlists', icon: ListIcon, className: undefined },
  { href: '/history', label: 'History', icon: ClockIcon, className: 'extra' },
  { href: '/queue', label: 'Queue', icon: QueueIcon, className: undefined },
  { href: '/upload', label: 'Upload', icon: UploadIcon, className: 'mobile-only' },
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
    <div className="app">
      {user && (
        <aside className="sidebar">
          <Logo />
          <nav aria-label="Main">
            {PAGES.map((page) => {
              const Icon = page.icon;
              return (
                <Link
                  key={page.href}
                  href={page.href}
                  className={page.className}
                  aria-current={(page.href === '/' ? pathname === '/' : pathname.startsWith(page.href)) ? 'page' : undefined}
                >
                  <Icon />
                  {page.label}
                </Link>
              );
            })}
          </nav>
          <Link className="button upload" href="/upload">
            <UploadIcon size={18} />
            Upload a track
          </Link>
          <div className="who">
            <Cover seed={user.displayName} className="avatar" />
            <div>
              <strong>{user.displayName}</strong>
              <span className="notice">Listener</span>
            </div>
            <button className="icon" onClick={signOut} aria-label="Sign out" title="Sign out">
              <SignOutIcon size={20} />
            </button>
          </div>
        </aside>
      )}
      <main className="content">
        {user && (
          <div className="topbar">
            <Logo />
            <SearchBox />
            <button className="icon signout-mobile" onClick={signOut} aria-label="Sign out">
              <SignOutIcon size={20} />
            </button>
          </div>
        )}
        <div className="page" key={pathname}>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {user ? children : !error && <div className="skeleton" aria-label="Loading" />}
        </div>
      </main>
    </div>
  );
}

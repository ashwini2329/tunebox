'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Library } from '../components/library';
import { currentUser, User } from '../lib/api';

export default function HomePage() {
  // undefined: still loading, null: signed out
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [error, setError] = useState('');

  useEffect(() => {
    currentUser()
      .then(setUser)
      .catch((e: Error) => setError(e.message));
  }, []);

  if (user) {
    return (
      <main className="wide">
        <Library user={user} onSignOut={() => setUser(null)} />
      </main>
    );
  }

  return (
    <main>
      <div className="card">
        <h1>Tunebox</h1>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {user === undefined && !error && <p>Loading…</p>}
        {user === null && (
          <>
            <p>Stream your music from anywhere.</p>
            <Link className="button" href="/sign-up">
              Create an account
            </Link>
            <p>
              Already have one? <Link href="/sign-in">Sign in</Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}

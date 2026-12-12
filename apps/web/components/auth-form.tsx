'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { post } from '../lib/api';
import { Cover } from './cover';
import { Logo } from './logo';

export function AuthForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const signUp = mode === 'sign-up';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await post(signUp ? '/auth/register' : '/auth/login', data);
      router.push('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="auth-art" aria-hidden>
        <div className="mosaic">
          {['aurora', 'neon', 'sunset', 'tide', 'ember', 'velvet', 'orbit', 'bloom', 'echo'].map((seed) => (
            <Cover key={seed} seed={seed} />
          ))}
        </div>
        <h2 className="gradient-text">Your sound, in full colour.</h2>
        <p>Upload, like, build playlists and let the radio find your next favourite track.</p>
      </div>
      <div className="auth-panel">
      <div className="card">
        <Logo />
        <h1>{signUp ? 'Create your account' : 'Welcome back'}</h1>
        <form onSubmit={submit}>
          {signUp && (
            <label>
              Name
              <input name="displayName" autoComplete="name" required maxLength={60} />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={signUp ? 'new-password' : 'current-password'}
              minLength={signUp ? 8 : undefined}
              maxLength={128}
              required
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button disabled={busy}>{busy ? 'Please wait…' : signUp ? 'Sign up' : 'Sign in'}</button>
        </form>
        <p>
          {signUp ? 'Already have an account? ' : 'New here? '}
          <Link href={signUp ? '/sign-in' : '/sign-up'}>{signUp ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </div>
      </div>
    </main>
  );
}

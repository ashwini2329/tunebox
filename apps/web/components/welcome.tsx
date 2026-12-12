import Link from 'next/link';
import { Cover } from './cover';
import { Logo } from './logo';

/** What a signed-out visitor sees at the home address. */
export function Welcome() {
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
          <h1>Stream your music from anywhere</h1>
          <Link className="button" href="/sign-up">
            Create an account
          </Link>
          <p>
            Already have one? <Link href="/sign-in">Sign in</Link>
          </p>
        </div>
      </div>
    </main>
  );
}

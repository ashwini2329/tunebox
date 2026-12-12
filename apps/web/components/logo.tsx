import Link from 'next/link';

/** The wordmark: three bars that bounce, like a level meter. */
export function Logo() {
  return (
    <Link href="/" className="logo" aria-label="Tunebox home">
      <span className="logo-mark" aria-hidden>
        <span className="logo-bars">
          <i />
          <i />
          <i />
        </span>
      </span>
      <span>Tunebox</span>
    </Link>
  );
}

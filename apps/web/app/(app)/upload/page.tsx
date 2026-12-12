'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { RequestError, uploadTrack } from '../../../lib/api';

export default function UploadPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if ((form.get('file') as File).size > 100 * 1024 * 1024) return setError('Files can be at most 100 MB');
    setBusy(true);
    setError('');
    try {
      await uploadTrack(form);
      router.push('/');
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return router.push('/sign-in');
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card upload-card">
        <h1>Upload a <span className="gradient-text">track</span></h1>
        <p>Share your own sound. Pick a file and it will be ready to play in a moment.</p>
        <form onSubmit={submit}>
          {/* The server reads the text fields before the file, so the file goes last */}
          <label>
            Title
            <input name="title" required maxLength={200} />
          </label>
          <label>
            Artist
            <input name="artist" required maxLength={200} />
          </label>
          <label>
            Where is this audio from?
            <select name="license" required defaultValue="">
              <option value="" disabled>
                Choose one
              </option>
              <option value="own">I made it</option>
              <option value="public-domain">Public domain</option>
              <option value="cc0">Creative Commons CC0</option>
              <option value="cc-by">Creative Commons BY</option>
              <option value="cc-by-sa">Creative Commons BY-SA</option>
              <option value="cc-by-nd">Creative Commons BY-ND</option>
              <option value="cc-by-nc">Creative Commons BY-NC (personal use)</option>
              <option value="cc-by-nc-sa">Creative Commons BY-NC-SA (personal use)</option>
              <option value="cc-by-nc-nd">Creative Commons BY-NC-ND (personal use)</option>
            </select>
          </label>
          <label>
            Audio file (MP3, M4A, WAV, FLAC, Ogg; up to 100 MB)
            <input name="file" type="file" accept="audio/*" required />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
        </form>
        <Link href="/">Back to your library</Link>
      </div>
    </>
  );
}

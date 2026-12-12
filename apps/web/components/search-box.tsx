'use client';

import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { suggest } from '../lib/api';
import { SearchIcon } from './icons';

/** The search field in the header. Typing offers completions; Enter opens the results. */
export function SearchBox() {
  const router = useRouter();
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    // Wait for a pause in typing, and ignore an answer that arrives after a newer question
    let current = true;
    const timer = setTimeout(() => {
      suggest(q)
        .then((list) => current && setSuggestions(list))
        .catch(() => current && setSuggestions([]));
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const q = text.trim();
    if (q) router.push(`/search?q=${encodeURIComponent(q)}`);
  }

  return (
    <form role="search" className="inline" onSubmit={submit}>
      <div className="search-field">
        <SearchIcon size={20} />
        <input
          type="search"
          aria-label="Search"
          placeholder="Search tracks, artists and playlists"
          list="search-suggestions"
          value={text}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <datalist id="search-suggestions">
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </form>
  );
}

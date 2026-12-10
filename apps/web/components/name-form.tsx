'use client';

import type { FormEvent } from 'react';

/** A one-field form for naming or renaming a playlist. */
export function NameForm({
  label,
  button,
  initial = '',
  onSubmit,
}: {
  label: string;
  button: string;
  initial?: string;
  onSubmit: (name: string) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get('name')).trim();
    if (!name) return;
    onSubmit(name);
    form.reset();
  }

  return (
    <form className="inline" onSubmit={submit}>
      <input name="name" aria-label={label} placeholder={label} defaultValue={initial} required maxLength={100} />
      <button>{button}</button>
    </form>
  );
}

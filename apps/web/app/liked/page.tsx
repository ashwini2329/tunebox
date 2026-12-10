'use client';

import { AppShell } from '../../components/app-shell';
import { SavedTracks } from '../../components/saved-tracks';
import { likedTracks } from '../../lib/api';

export default function LikedPage() {
  return (
    <AppShell>
      <SavedTracks heading="Liked" empty="Press ♡ on a track to keep it here." fetch={likedTracks} />
    </AppShell>
  );
}

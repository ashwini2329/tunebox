'use client';

import { AppShell } from '../../components/app-shell';
import { SavedTracks } from '../../components/saved-tracks';
import { recentTracks } from '../../lib/api';

export default function HistoryPage() {
  return (
    <AppShell>
      <SavedTracks heading="Recently played" empty="Tracks you listen to show up here." fetch={recentTracks} />
    </AppShell>
  );
}

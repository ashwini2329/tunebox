'use client';

import { SavedTracks } from '../../../components/saved-tracks';
import { recentTracks } from '../../../lib/api';

export default function HistoryPage() {
  return (
    <>
      <SavedTracks heading="Recently played" empty="Tracks you listen to show up here." fetch={recentTracks} />
    </>
  );
}

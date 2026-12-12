'use client';

import { SavedTracks } from '../../../components/saved-tracks';
import { likedTracks } from '../../../lib/api';

export default function LikedPage() {
  return (
    <>
      <SavedTracks heading="Liked" empty="Press ♡ on a track to keep it here." fetch={likedTracks} />
    </>
  );
}

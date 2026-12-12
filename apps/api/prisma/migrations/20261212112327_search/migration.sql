-- Trigram matching finds words despite typos, and speeds up substring search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "artists_name_idx" ON "artists" USING GIN ("name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "playlists_title_idx" ON "playlists" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "tracks_title_idx" ON "tracks" USING GIN ("title" gin_trgm_ops);

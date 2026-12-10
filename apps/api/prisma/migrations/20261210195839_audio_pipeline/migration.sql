/*
  Warnings:

  - Added the required column `uploader_id` to the `tracks` table without a default value. This is not possible if the table is not empty.

*/
-- AlterEnum
ALTER TYPE "TrackStatus" ADD VALUE 'FAILED';

-- AlterTable
ALTER TABLE "tracks" ADD COLUMN     "failure_reason" TEXT,
ADD COLUMN     "loudness_lufs" DOUBLE PRECISION,
ADD COLUMN     "uploader_id" UUID NOT NULL,
ALTER COLUMN "duration_ms" SET DEFAULT 0;

-- CreateIndex
CREATE INDEX "tracks_uploader_id_idx" ON "tracks"("uploader_id");

-- AddForeignKey
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

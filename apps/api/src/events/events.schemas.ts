import { z } from 'zod';

export const MAX_BATCH = 50;

export const eventSchema = z.object({
  eventId: z.uuid(),
  type: z.enum(['play', 'skip']),
  trackId: z.uuid(),
  msPlayed: z.int().min(0),
  clientTime: z.iso.datetime({ offset: true }).optional(),
});

// Events are checked one by one, so that a bad one cannot block the good ones behind it
export const batchSchema = z.object({ events: z.array(z.unknown()).min(1).max(MAX_BATCH) });

export type PlaybackEventInput = z.infer<typeof eventSchema>;

/** What the consumers receive for every accepted event. */
export type PlaybackPayload = {
  eventId: string;
  userId: string;
  trackId: string;
  msPlayed: number;
  occurredAt: string;
};

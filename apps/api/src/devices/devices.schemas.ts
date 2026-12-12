import { z } from 'zod';

export const MAX_QUEUE = 200;

const trackSchema = z.object({
  id: z.uuid(),
  title: z.string().max(300),
  artist: z.string().max(300),
  durationMs: z.number().int().min(0),
  license: z.string().max(40),
  status: z.string().max(20),
  failureReason: z.string().max(300).nullable(),
  mine: z.boolean(),
  liked: z.boolean(),
  plays: z.number().int().min(0),
});

/** What the playing device reports about itself. The queue is sent only when it changes. */
export const stateSchema = z.object({
  trackId: z.uuid().nullable(),
  positionMs: z.number().int().min(0).max(24 * 3600_000),
  playing: z.boolean(),
  repeat: z.enum(['off', 'all', 'one']),
  index: z.number().int().min(0).max(MAX_QUEUE),
  queue: z.array(trackSchema).max(MAX_QUEUE).optional(),
});
export type DeviceState = z.infer<typeof stateSchema> & { queue: z.infer<typeof trackSchema>[]; at: number };

const seq = z.number().int().min(0);

export const messageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('state'), seq, state: stateSchema }),
  z.object({
    type: z.literal('command'),
    seq,
    to: z.string(),
    cmd: z.enum(['play', 'pause', 'toggle', 'next', 'prev', 'seek']),
    positionMs: z.number().int().min(0).optional(),
  }),
  z.object({ type: z.literal('transfer'), seq, to: z.string() }),
]);
export type ClientMessage = z.infer<typeof messageSchema>;

export const deviceParams = z.object({
  device: z.string().regex(/^[\w-]{8,64}$/),
  name: z.string().trim().min(1).max(40).default('Browser'),
});

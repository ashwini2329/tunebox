import { z } from 'zod';

export const MAX_QUEUE = 500;

export const playSchema = z.object({ trackId: z.uuid() });

export const queueSchema = z.object({
  trackIds: z.array(z.uuid()).max(MAX_QUEUE),
  currentIndex: z.int().min(0),
});

export const titleSchema = z.object({ title: z.string().trim().min(1, 'Enter a name').max(100) });

const version = z.int().min(0);
export const editSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), version, trackId: z.uuid() }),
  z.object({ op: z.literal('remove'), version, itemId: z.uuid() }),
  z.object({ op: z.literal('move'), version, itemId: z.uuid(), toIndex: z.int().min(0) }),
]);

export type QueueInput = z.infer<typeof queueSchema>;
export type EditInput = z.infer<typeof editSchema>;

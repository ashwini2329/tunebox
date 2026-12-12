import { z } from 'zod';

export const SEARCH_TYPES = ['tracks', 'artists', 'playlists'] as const;

export const searchSchema = z.object({
  q: z.string().trim().max(100).default(''),
  // Comma-separated, such as "tracks,artists"; all types when left out
  types: z
    .string()
    .optional()
    .transform((value) => (value ? value.split(',') : [...SEARCH_TYPES]))
    .pipe(z.array(z.enum(SEARCH_TYPES)).min(1)),
});

export type SearchInput = z.infer<typeof searchSchema>;

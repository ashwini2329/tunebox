import { z } from 'zod';

export const LICENSES = ['own', 'public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'cc-by-nd', 'cc-by-nc', 'cc-by-nc-sa', 'cc-by-nc-nd'] as const;

export const uploadSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(200),
  artist: z.string().trim().min(1, 'Enter an artist').max(200),
  license: z.enum(LICENSES, 'Choose where this audio comes from'),
  language: z.string().trim().toLowerCase().regex(/^[a-z]{2}$/).optional(),
});

export const listSchema = z.object({ cursor: z.uuid().optional() });

export type UploadInput = z.infer<typeof uploadSchema>;
export type ListInput = z.infer<typeof listSchema>;

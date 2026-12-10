import { z } from 'zod';

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254));

export const registerSchema = z.object({
  email,
  // The upper bound stops very long inputs from tying up the password hasher
  password: z.string().min(8, 'Use at least 8 characters').max(128, 'Use at most 128 characters'),
  displayName: z.string().trim().min(1, 'Enter a name').max(60),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

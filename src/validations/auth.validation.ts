import { z } from 'zod';

export const registerValidationSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name is too short'),
    email: z.string().trim().toLowerCase().email('Invalid email address'),
    password: z.string().min(6, 'Password must be 6+ characters'),
    // ADMIN accounts are created via the seed script only
    role: z.enum(['TENANT', 'LANDLORD']),
  }),
});

export const loginValidationSchema = z.object({
  body: z.object({
    email: z.string().trim().toLowerCase().email('Invalid email address'),
    password: z.string().min(1, 'Password is required'),
  }),
});
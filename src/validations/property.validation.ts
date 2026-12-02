import { z } from 'zod';

const propertyBody = z.object({
  title: z.string().trim().min(3),
  description: z.string().trim().min(10),
  price: z.number().positive(),
  location: z.string().trim().min(2),
  categoryId: z.string().uuid(),
  amenities: z.array(z.string()),
  images: z.array(z.string().min(1)),
});

export const createPropertyValidation = z.object({
  body: propertyBody.extend({ images: z.array(z.string().min(1)).default([]) }),
});

export const updatePropertyValidation = z.object({
  body: propertyBody.partial().extend({ isAvailable: z.boolean().optional() }),
});
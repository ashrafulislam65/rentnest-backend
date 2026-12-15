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

export const leaseSchema = z
  .object({
    ownerName: z.string().min(2).max(100),
    ownerPhone: z.string().min(6).max(20),
    leaseRent: z.number().positive(),
    leaseStart: z.string().min(8),
    leaseEnd: z.string().min(8),
    documentUrl: z.string().url(),
  })
  .refine((l) => new Date(l.leaseEnd) > new Date(l.leaseStart), {
    message: 'Lease end must be after lease start',
    path: ['leaseEnd'],
  });

const roomInput = z.object({
  name: z.string().min(1).max(60),
  price: z.number().positive(),
  capacity: z.number().int().min(1).max(10).default(1),
  hasAttachedBath: z.boolean().default(false),
  hasBalcony: z.boolean().default(false),
});

export const createPropertyValidation = z.object({
  body: z
    .object({
      title: z.string().min(3),
      description: z.string(),
      price: z.number().positive().optional(),
      location: z.string(),
      categoryId: z.string().uuid(),
      amenities: z.array(z.string()),
      images: z.array(z.string()).optional().default([]),
      genderPref: z.enum(['ANY', 'MALE', 'FEMALE']).optional(),
      university: z.string().min(2).max(120).optional(),
      distanceKm: z.number().min(0).max(100).optional(),
      mealIncluded: z.boolean().optional(),
      holderType: z.enum(['OWNER', 'LEASEHOLDER']).default('OWNER'),
      rooms: z.array(roomInput).max(20).optional(),
      lease: leaseSchema.optional(),
    })
    .refine((b) => b.price !== undefined || (b.rooms?.length ?? 0) > 0, {
      message: 'Provide a price or at least one room',
      path: ['price'],
    })
    .refine((b) => b.holderType !== 'LEASEHOLDER' || !!b.lease, {
      message: 'Lease details are required for a leaseholder listing',
      path: ['lease'],
    }),
});

export const updatePropertyValidation = z.object({
  body: propertyBody.partial().extend({ isAvailable: z.boolean().optional() }),
});
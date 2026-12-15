import { Request, Response, NextFunction } from 'express';
import { Prisma, VerificationStatus } from '@prisma/client';
import { z } from 'zod';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

const reviewSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  note: z.string().max(500).optional(),
});

// GET /admin/listings?status=PENDING  (oldest first, so nobody waits forever)
export const getListingsForReview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = String(req.query.status ?? 'PENDING');
    const where: Prisma.PropertyWhereInput = { holderType: 'LEASEHOLDER' };
    if (['PENDING', 'VERIFIED', 'REJECTED'].includes(status)) {
      where.verificationStatus = status as VerificationStatus;
    }

    const listings = await prisma.property.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      include: {
        lease: true,
        rooms: true,
        category: true,
        landlord: { select: { id: true, name: true, email: true } },
      },
    });
    res.status(200).json({ success: true, data: listings });
  } catch (error) { next(error); }
};

export const reviewListing = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? 'Invalid input' });
    }
    const { decision, note } = parsed.data;
    if (decision === 'REJECTED' && !note?.trim()) {
      return res.status(400).json({ success: false, message: 'Please write the reason for rejecting' });
    }

    const id = String(req.params.id);
    const property = await prisma.property.findFirst({
      where: { id, holderType: 'LEASEHOLDER', lease: { isNot: null } },
      select: { id: true, landlordId: true },
    });
    if (!property) return res.status(404).json({ success: false, message: 'Listing not found' });

    await prisma.$transaction([
      prisma.property.update({ where: { id }, data: { verificationStatus: decision } }),
      prisma.propertyLease.update({
        where: { propertyId: id },
        data: { reviewNote: note?.trim() || null, reviewedById: req.user!.id, reviewedAt: new Date() },
      }),
    ]);

    await logActivity(req, {
      action: decision === 'VERIFIED' ? ACTIVITY.LISTING_VERIFIED : ACTIVITY.LISTING_REJECTED,
      entityType: 'PROPERTY',
      entityId: id,
      metadata: { landlordId: property.landlordId, note: note ?? null },
    });

    res.status(200).json({ success: true, message: decision === 'VERIFIED' ? 'Listing verified' : 'Listing rejected' });
  } catch (error) { next(error); }
};
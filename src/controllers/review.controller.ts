import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

export const createReview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { propertyId, comment } = req.body;
    const rating = Number(req.body.rating);

    if (!propertyId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, message: 'Rating must be a whole number from 1 to 5' });
    }
    if (typeof comment !== 'string' || comment.trim().length < 3) {
      return res.status(400).json({ success: false, message: 'Please write a short comment' });
    }

    const rented = await prisma.rentalRequest.findFirst({
      where: { tenantId: req.user!.id, propertyId: String(propertyId), status: { in: ['ACTIVE', 'COMPLETED'] } },
    });
    if (!rented) {
      return res.status(403).json({ success: false, message: 'You can only review properties you have rented' });
    }

    const existing = await prisma.review.findFirst({
      where: { tenantId: req.user!.id, propertyId: String(propertyId) },
    });
    if (existing) {
      return res.status(409).json({ success: false, message: 'You have already reviewed this property' });
    }

    const review = await prisma.review.create({
      data: { propertyId: String(propertyId), tenantId: req.user!.id, rating, comment: comment.trim() },
    });
    await logActivity(req, { action: ACTIVITY.REVIEW_CREATE, entityType: 'REVIEW', entityId: review.id, metadata: { propertyId: String(propertyId), rating } });
    res.status(201).json({ success: true, message: 'Review submitted', data: review });
  } catch (error) { next(error); }
};

export const getPropertyReviews = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const reviews = await prisma.review.findMany({
      where: { propertyId: String(req.params.propertyId) },
      include: { tenant: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: reviews });
  } catch (error) { next(error); }
};
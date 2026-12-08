import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

export const submitRentalRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { propertyId, startDate, endDate } = req.body;
    if (!propertyId || !startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'propertyId, startDate and endDate are required' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid date' });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (start < today) {
      return res.status(400).json({ success: false, message: 'Move-in date cannot be in the past' });
    }
    if (end <= start) {
      return res.status(400).json({ success: false, message: 'Move-out date must be after move-in date' });
    }

    const property = await prisma.property.findUnique({ where: { id: String(propertyId) } });
    if (!property) return res.status(404).json({ success: false, message: 'Property not found' });
    if (!property.isAvailable) {
      return res.status(400).json({ success: false, message: 'This property is not available' });
    }

    const duplicate = await prisma.rentalRequest.findFirst({
      where: {
        tenantId: req.user!.id,
        propertyId: property.id,
        status: { in: ['PENDING', 'APPROVED', 'ACTIVE'] },
      },
    });
    if (duplicate) {
      return res.status(409).json({ success: false, message: 'You already have an open request for this property' });
    }

    const rental = await prisma.rentalRequest.create({
      data: { propertyId: property.id, tenantId: req.user!.id, startDate: start, endDate: end },
    });
    await logActivity(req, {
      action: ACTIVITY.RENTAL_REQUEST_CREATE,
      entityType: 'RENTAL_REQUEST',
      entityId: rental.id,
      rentalRequestId: rental.id,
      metadata: { propertyId: property.id, startDate, endDate },
    });
    res.status(201).json({ success: true, message: 'Rental request submitted', data: rental });
  } catch (error) { next(error); }
};

export const getTenantRentals = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rentals = await prisma.rentalRequest.findMany({
      where: { tenantId: req.user!.id },
      include: { property: true, payment: true },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: rentals });
  } catch (error) { next(error); }
};

export const getRentalById = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rental = await prisma.rentalRequest.findUnique({
      where: { id: String(req.params.id) },
      include: { property: true, payment: true, tenant: { select: { id: true, name: true, email: true } } },
    });

    if (!rental) return res.status(404).json({ success: false, message: 'Rental request not found' });

    if (rental.tenantId !== req.user!.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this request' });
    }

    res.status(200).json({ success: true, data: rental });
  } catch (error) { next(error); }
};
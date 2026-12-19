import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';
import { bookedCount } from '../services/availability.js';
export const submitRentalRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { propertyId, roomId, startDate, endDate } = req.body;
    const start = new Date(startDate);
    const end = new Date(endDate);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid dates' });
    }
    if (end <= start) {
      return res.status(400).json({ success: false, message: 'End date must be after start date' });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (start < today) {
      return res.status(400).json({ success: false, message: 'Start date cannot be in the past' });
    }

    const property = await prisma.property.findUnique({
      where: { id: String(propertyId) },
      include: { rooms: { select: { id: true, capacity: true, isAvailable: true } } },
    });
    if (!property || !property.isAvailable) {
      return res.status(404).json({ success: false, message: 'Property not available' });
    }
    // Leaseholder listings must be verified by an admin first
    if (property.holderType === 'LEASEHOLDER' && property.verificationStatus !== 'VERIFIED') {
      return res.status(404).json({ success: false, message: 'Property not available' });
    }
    if (property.landlordId === req.user!.id) {
      return res.status(400).json({ success: false, message: 'You cannot rent your own property' });
    }

    // A flat with rooms is rented room by room; a flat without rooms is rented as a whole
    let capacity = 1;
    let chosenRoomId: string | null = null;
    if (property.rooms.length > 0) {
      const room = property.rooms.find((r) => r.id === String(roomId ?? ''));
      if (!room) return res.status(400).json({ success: false, message: 'Please choose a room' });
      if (!room.isAvailable) return res.status(409).json({ success: false, message: 'This room is not available' });
      capacity = room.capacity;
      chosenRoomId = room.id;
    }

    const duplicate = await prisma.rentalRequest.findFirst({
      where: {
        propertyId: property.id,
        tenantId: req.user!.id,
        status: { in: ['PENDING', 'APPROVED', 'ACTIVE'] },
        startDate: { lt: end },
        endDate: { gt: start },
      },
      select: { id: true },
    });
    if (duplicate) {
      return res.status(409).json({ success: false, message: 'You already have a request for these dates' });
    }

    const taken = await bookedCount({ propertyId: property.id, roomId: chosenRoomId }, start, end);
    if (taken >= capacity) {
      return res.status(409).json({ success: false, message: 'No space left for these dates' });
    }

    const rental = await prisma.rentalRequest.create({
      data: {
        propertyId: property.id,
        roomId: chosenRoomId,
        tenantId: req.user!.id,
        startDate: start,
        endDate: end,
      },
    });

    await logActivity(req, {
      action: ACTIVITY.RENTAL_REQUEST_CREATE,
      entityType: 'RENTAL_REQUEST',
      entityId: rental.id,
      rentalRequestId: rental.id,
      metadata: { propertyId: property.id, roomId: chosenRoomId, startDate, endDate },
    });

    res.status(201).json({ success: true, message: 'Rental request submitted', data: rental });
  } catch (error) { next(error); }
};
export const getTenantRentals = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rentals = await prisma.rentalRequest.findMany({
      where: { tenantId: req.user!.id },
      // include-er bhitore:
      include: { property: true, room: { select: { id: true, name: true, price: true } } },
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
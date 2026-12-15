import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma.js';
import { bookedCount } from '../services/availability.js';

function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// GET /properties/:id/availability?start=2027-01-01&end=2027-06-30
export const getAvailability = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const property = await prisma.property.findUnique({
      where: { id: String(req.params.id) },
      select: {
        id: true,
        isAvailable: true,
        holderType: true,
        verificationStatus: true,
        rooms: {
          orderBy: { price: 'asc' },
          select: {
            id: true,
            name: true,
            price: true,
            capacity: true,
            hasAttachedBath: true,
            hasBalcony: true,
            isAvailable: true,
          },
        },
      },
    });
    if (!property) return res.status(404).json({ success: false, message: 'Property not found' });

    const start = parseDate(req.query.start) ?? new Date();
    const end = parseDate(req.query.end) ?? new Date(start.getTime() + 24 * 60 * 60 * 1000);

    // Unverified leaseholder listings can never be booked
    const open =
      property.isAvailable && (property.holderType === 'OWNER' || property.verificationStatus === 'VERIFIED');

    if (property.rooms.length === 0) {
      const taken = await bookedCount({ propertyId: property.id }, start, end);
      return res.status(200).json({
        success: true,
        data: { hasRooms: false, wholeFlatAvailable: open && taken < 1, rooms: [] },
      });
    }

    const rooms = await Promise.all(
      property.rooms.map(async (room) => {
        const taken = await bookedCount({ propertyId: property.id, roomId: room.id }, start, end);
        return { ...room, left: open && room.isAvailable ? Math.max(0, room.capacity - taken) : 0 };
      })
    );

    res.status(200).json({ success: true, data: { hasRooms: true, wholeFlatAvailable: false, rooms } });
  } catch (error) { next(error); }
};
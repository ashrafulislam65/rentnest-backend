import { RequestStatus } from '@prisma/client';
import prisma from '../config/prisma.js';

// Approved and active bookings hold a room
const HOLDING: RequestStatus[] = ['APPROVED', 'ACTIVE'];

// With a roomId it counts bookings of that room; without one it counts bookings of the whole flat
export async function bookedCount(
  target: { propertyId: string; roomId?: string | null },
  start: Date,
  end: Date,
  excludeRequestId?: string
) {
  return prisma.rentalRequest.count({
    where: {
      ...(target.roomId ? { roomId: target.roomId } : { propertyId: target.propertyId }),
      status: { in: HOLDING },
      startDate: { lt: end },
      endDate: { gt: start },
      ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
    },
  });
}
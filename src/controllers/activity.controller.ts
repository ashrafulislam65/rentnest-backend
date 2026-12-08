import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

const userSelect = { id: true, name: true, email: true, role: true } as const;

function parseDate(value: unknown, endOfDay = false): Date | null {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // A date-only value ("2026-12-07") for "to" should include that whole day
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) date.setDate(date.getDate() + 1);
  return date;
}

export const getLogs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const { userId, action, status, entityType, entityId, rentalRequestId, q } = req.query;

    const where: Prisma.ActivityLogWhereInput = {};
    if (userId) where.userId = String(userId);
    if (action) where.action = String(action);
    if (status) where.status = String(status);
    if (entityType) where.entityType = String(entityType);
    if (entityId) where.entityId = String(entityId);
    if (rentalRequestId) where.rentalRequestId = String(rentalRequestId);
    if (q) {
      where.user = {
        OR: [
          { email: { contains: String(q), mode: 'insensitive' } },
          { name: { contains: String(q), mode: 'insensitive' } },
        ],
      };
    }

    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to, true);
    if (from || to) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (from) createdAt.gte = from;
      if (to) createdAt.lt = to;
      where.createdAt = createdAt;
    }

    const [total, logs] = await Promise.all([
      prisma.activityLog.count({ where }),
      prisma.activityLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { user: { select: userSelect } },
      }),
    ]);

    res.status(200).json({
      success: true,
      data: logs,
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) { next(error); }
};

// One call = the whole story of a rental: request, approval, payment attempts, invoice views
export const getRentalTimeline = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const rental = await prisma.rentalRequest.findUnique({
      where: { id },
      include: {
        tenant: { select: userSelect },
        property: { include: { landlord: { select: userSelect } } },
        payment: true,
      },
    });
    if (!rental) return res.status(404).json({ success: false, message: 'Rental request not found' });

    const [events, tenantRecent] = await Promise.all([
      prisma.activityLog.findMany({
        where: { rentalRequestId: id },
        orderBy: { createdAt: 'asc' },
        include: { user: { select: userSelect } },
      }),
      prisma.activityLog.findMany({
        where: { userId: rental.tenantId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { user: { select: userSelect } },
      }),
    ]);

    res.status(200).json({ success: true, data: { rental, events, tenantRecent } });
  } catch (error) { next(error); }
};
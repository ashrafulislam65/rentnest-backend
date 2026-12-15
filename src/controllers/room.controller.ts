import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';
import { leaseSchema } from '../validations/property.validation.js';

const roomSchema = z.object({
  name: z.string().min(1).max(60),
  price: z.number().positive(),
  capacity: z.number().int().min(1).max(10).default(1),
  hasAttachedBath: z.boolean().default(false),
  hasBalcony: z.boolean().default(false),
  isAvailable: z.boolean().default(true),
});

// No defaults here, so an update never resets a field the user did not send
const roomUpdateSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  price: z.number().positive().optional(),
  capacity: z.number().int().min(1).max(10).optional(),
  hasAttachedBath: z.boolean().optional(),
  hasBalcony: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
});

// Keeps the "starting from" price on the listing equal to the cheapest room
async function syncPrice(propertyId: string) {
  const cheapest = await prisma.room.aggregate({ where: { propertyId }, _min: { price: true } });
  if (cheapest._min.price != null) {
    await prisma.property.update({ where: { id: propertyId }, data: { price: cheapest._min.price } });
  }
}

export const addRoom = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = roomSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? 'Invalid input' });
    }
    const propertyId = String(req.params.id);
    const property = await prisma.property.findFirst({
      where: { id: propertyId, landlordId: req.user!.id },
      select: { id: true },
    });
    if (!property) return res.status(404).json({ success: false, message: 'Property not found' });

    const room = await prisma.room.create({ data: { ...parsed.data, propertyId } });
    await syncPrice(propertyId);

    await logActivity(req, {
      action: ACTIVITY.ROOM_CREATE,
      entityType: 'PROPERTY',
      entityId: propertyId,
      metadata: { roomId: room.id, name: room.name, price: room.price },
    });
    res.status(201).json({ success: true, message: 'Room added', data: room });
  } catch (error) { next(error); }
};

export const updateRoom = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = roomUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? 'Invalid input' });
    }
    if (Object.keys(parsed.data).length === 0) {
      return res.status(400).json({ success: false, message: 'Nothing to update' });
    }
    const id = String(req.params.roomId);
    const existing = await prisma.room.findFirst({
      where: { id, property: { landlordId: req.user!.id } },
      select: { id: true, propertyId: true },
    });
    if (!existing) return res.status(404).json({ success: false, message: 'Room not found' });

    const room = await prisma.room.update({ where: { id }, data: parsed.data });
    await syncPrice(existing.propertyId);

    await logActivity(req, {
      action: ACTIVITY.ROOM_UPDATE,
      entityType: 'PROPERTY',
      entityId: existing.propertyId,
      metadata: { roomId: id, fields: Object.keys(parsed.data) },
    });
    res.status(200).json({ success: true, message: 'Room updated', data: room });
  } catch (error) { next(error); }
};

export const deleteRoom = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.roomId);
    const existing = await prisma.room.findFirst({
      where: { id, property: { landlordId: req.user!.id } },
      select: { id: true, propertyId: true, name: true },
    });
    if (!existing) return res.status(404).json({ success: false, message: 'Room not found' });

    const inUse = await prisma.rentalRequest.count({
      where: { roomId: id, status: { in: ['PENDING', 'APPROVED', 'ACTIVE'] } },
    });
    if (inUse > 0) {
      return res.status(409).json({ success: false, message: 'This room has open requests or tenants' });
    }

    await prisma.room.delete({ where: { id } });
    await syncPrice(existing.propertyId);

    await logActivity(req, {
      action: ACTIVITY.ROOM_DELETE,
      entityType: 'PROPERTY',
      entityId: existing.propertyId,
      metadata: { roomId: id, name: existing.name },
    });
    res.status(200).json({ success: true, message: 'Room deleted' });
  } catch (error) { next(error); }
};

// The landlord sees their own lease info and why it was rejected
export const getMyLease = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const property = await prisma.property.findFirst({
      where: { id: String(req.params.id), landlordId: req.user!.id },
      select: { id: true, holderType: true, verificationStatus: true, lease: true },
    });
    if (!property) return res.status(404).json({ success: false, message: 'Property not found' });
    res.status(200).json({ success: true, data: property });
  } catch (error) { next(error); }
};

// After a rejection the landlord fixes the details and sends them again for review
export const resubmitLease = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = leaseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? 'Invalid input' });
    }
    const id = String(req.params.id);
    const property = await prisma.property.findFirst({
      where: { id, landlordId: req.user!.id, holderType: 'LEASEHOLDER' },
      select: { id: true, verificationStatus: true },
    });
    if (!property) return res.status(404).json({ success: false, message: 'Property not found' });
    if (property.verificationStatus === 'VERIFIED') {
      return res.status(400).json({ success: false, message: 'This listing is already verified' });
    }

    const l = parsed.data;
    await prisma.$transaction([
      prisma.propertyLease.update({
        where: { propertyId: id },
        data: {
          ownerName: l.ownerName,
          ownerPhone: l.ownerPhone,
          leaseRent: l.leaseRent,
          leaseStart: new Date(l.leaseStart),
          leaseEnd: new Date(l.leaseEnd),
          documentUrl: l.documentUrl,
          reviewNote: null,
          reviewedById: null,
          reviewedAt: null,
        },
      }),
      prisma.property.update({ where: { id }, data: { verificationStatus: 'PENDING' } }),
    ]);

    await logActivity(req, { action: ACTIVITY.LEASE_RESUBMIT, entityType: 'PROPERTY', entityId: id });
    res.status(200).json({ success: true, message: 'Sent for review again' });
  } catch (error) { next(error); }
};
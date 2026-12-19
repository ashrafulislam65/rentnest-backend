import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';
import { bookedCount } from '../services/availability.js';

export const createProperty = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const b = req.body;
    const rooms: Array<{ name: string; price: number; capacity?: number; hasAttachedBath?: boolean; hasBalcony?: boolean }> =
      Array.isArray(b.rooms) ? b.rooms : [];
    const isLease = b.holderType === 'LEASEHOLDER';
    // For a flat with rooms, the listing price is "starting from" the cheapest room
    const price = rooms.length > 0 ? Math.min(...rooms.map((r) => r.price)) : b.price;

    const category = await prisma.category.findUnique({ where: { id: String(b.categoryId) }, select: { id: true } });
    if (!category) return res.status(400).json({ success: false, message: 'Category not found' });

    const property = await prisma.property.create({
      data: {
        title: b.title,
        description: b.description,
        price,
        location: b.location,
        amenities: b.amenities ?? [],
        images: b.images ?? [],
        categoryId: b.categoryId,
        landlordId: req.user!.id,
        genderPref: b.genderPref,
        university: b.university,
        distanceKm: b.distanceKm,
        mealIncluded: b.mealIncluded,
        holderType: isLease ? 'LEASEHOLDER' : 'OWNER',
        verificationStatus: isLease ? 'PENDING' : 'VERIFIED',
        rooms:
          rooms.length > 0
            ? {
                create: rooms.map((r) => ({
                  name: r.name,
                  price: r.price,
                  capacity: r.capacity ?? 1,
                  hasAttachedBath: r.hasAttachedBath ?? false,
                  hasBalcony: r.hasBalcony ?? false,
                })),
              }
            : undefined,
        lease: isLease
          ? {
              create: {
                ownerName: b.lease.ownerName,
                ownerPhone: b.lease.ownerPhone,
                leaseRent: b.lease.leaseRent,
                leaseStart: new Date(b.lease.leaseStart),
                leaseEnd: new Date(b.lease.leaseEnd),
                documentUrl: b.lease.documentUrl,
              },
            }
          : undefined,
      },
      include: { rooms: true },
    });

    await logActivity(req, {
      action: ACTIVITY.PROPERTY_CREATE,
      entityType: 'PROPERTY',
      entityId: property.id,
      metadata: { title: property.title, holderType: property.holderType, rooms: rooms.length },
    });

    res.status(201).json({
      success: true,
      message: isLease ? 'Property submitted. It will go live after admin verification.' : 'Property created',
      data: property,
    });
  } catch (error) { next(error); }
};

export const updateProperty = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const owned = await prisma.property.findFirst({
      where: { id, landlordId: req.user!.id },
      include: { _count: { select: { rooms: true } } },
    });
    if (!owned) return res.status(404).json({ success: false, message: 'Listing not found' });

    const b = req.body ?? {};
    const data: Prisma.PropertyUncheckedUpdateInput = {};
    if (b.title !== undefined) data.title = b.title;
    if (b.description !== undefined) data.description = b.description;
    if (b.location !== undefined) data.location = b.location;
    if (b.categoryId !== undefined) data.categoryId = b.categoryId;
    if (b.isAvailable !== undefined) data.isAvailable = b.isAvailable;
    if (b.university !== undefined) data.university = b.university;
    if (b.genderPref !== undefined) data.genderPref = b.genderPref;
    if (b.mealIncluded !== undefined) data.mealIncluded = b.mealIncluded;
    if (b.distanceKm !== undefined) data.distanceKm = b.distanceKm;
    if (b.amenities !== undefined) data.amenities = b.amenities;
    if (b.images !== undefined) data.images = b.images;
    // Room thakle price room theke ashe, tai shudhu room-chhara flat-er price edit hobe
    if (b.price !== undefined && owned._count.rooms === 0) data.price = b.price;

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ success: false, message: 'Nothing to update' });
    }

    const property = await prisma.property.update({ where: { id }, data });
    await logActivity(req, {
      action: ACTIVITY.PROPERTY_UPDATE,
      entityType: 'PROPERTY',
      entityId: id,
      metadata: { fields: Object.keys(data) },
    });
    res.status(200).json({ success: true, message: 'Listing updated', data: property });
  } catch (error) { next(error); }
};

export const deleteProperty = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const owned = await prisma.property.findFirst({ where: { id, landlordId: req.user!.id } });
    if (!owned) return res.status(404).json({ success: false, message: 'Listing not found' });

    const [rentals, reviews] = await Promise.all([
      prisma.rentalRequest.count({ where: { propertyId: id } }),
      prisma.review.count({ where: { propertyId: id } }),
    ]);
    if (rentals > 0 || reviews > 0) {
      return res.status(409).json({
        success: false,
        message: 'This listing has rental history. Mark it unavailable instead of deleting it.',
      });
    }

    await prisma.property.delete({ where: { id } });
    await logActivity(req, { action: ACTIVITY.PROPERTY_DELETE, entityType: 'PROPERTY', entityId: id, metadata: { title: owned.title } });
    res.status(200).json({ success: true, message: 'Listing removed successfully' });
  } catch (error) { next(error); }
};

export const getLandlordRequests = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const requests = await prisma.rentalRequest.findMany({
      where: { property: { landlordId: req.user!.id } },
      include: {
        tenant: { select: { id: true, name: true, email: true, avatar: true } },
        property: true,
        room: { select: { id: true, name: true, price: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: requests });
  } catch (error) { next(error); }
};

export const handleRentalRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const status = req.body?.status;
    if (status !== 'APPROVED' && status !== 'REJECTED') {
      return res.status(400).json({ success: false, message: 'Status must be APPROVED or REJECTED' });
    }

    // Only the landlord who owns the property can answer the request
    const request = await prisma.rentalRequest.findFirst({
      where: { id, property: { landlordId: req.user!.id } },
    });
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });
    if (request.status !== 'PENDING') {
      return res.status(400).json({ success: false, message: 'This request has already been handled' });
    }

    if (status === 'APPROVED') {
      const room = request.roomId
        ? await prisma.room.findUnique({ where: { id: request.roomId }, select: { capacity: true } })
        : null;
      const taken = await bookedCount(
        { propertyId: request.propertyId, roomId: request.roomId },
        request.startDate,
        request.endDate,
        request.id
      );
      if (taken >= (room?.capacity ?? 1)) {
        return res.status(409).json({ success: false, message: 'This room is already booked for these dates' });
      }
    }

    const updatedRequest = await prisma.rentalRequest.update({
      where: { id },
      data: { status },
    });

    await logActivity(req, {
      action: status === 'APPROVED' ? ACTIVITY.RENTAL_REQUEST_APPROVED : ACTIVITY.RENTAL_REQUEST_REJECTED,
      entityType: 'RENTAL_REQUEST',
      entityId: id,
      rentalRequestId: id,
      metadata: { propertyId: request.propertyId, tenantId: request.tenantId },
    });

    res.status(200).json({
      success: true,
      message: `Request ${status.toLowerCase()} successfully`,
      data: updatedRequest,
    });
  } catch (error) { next(error); }
};

export const getLandlordProperties = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const properties = await prisma.property.findMany({
      where: { landlordId: req.user!.id },
      include: { category: true, rooms: { orderBy: { price: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: properties });
  } catch (error) { next(error); }
};
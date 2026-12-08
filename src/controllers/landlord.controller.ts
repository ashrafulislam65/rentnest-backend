import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

export const createProperty = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const property = await prisma.property.create({
      data: { ...req.body, landlordId: req.user!.id },
    });
    await logActivity(req, { action: ACTIVITY.PROPERTY_CREATE, entityType: 'PROPERTY', entityId: property.id, metadata: { title: property.title } });
    res.status(201).json({ success: true, message: 'Listing created', data: property });
  } catch (error) { next(error); }
};

export const updateProperty = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const owned = await prisma.property.findFirst({ where: { id, landlordId: req.user!.id } });
    if (!owned) return res.status(404).json({ success: false, message: 'Listing not found' });

    const property = await prisma.property.update({ where: { id }, data: req.body });
    await logActivity(req, { action: ACTIVITY.PROPERTY_UPDATE, entityType: 'PROPERTY', entityId: id, metadata: { fields: Object.keys(req.body) } });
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
      },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: requests });
  } catch (error) { next(error); }
};

export const handleRentalRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { status } = req.body;
    if (status !== 'APPROVED' && status !== 'REJECTED') {
      return res.status(400).json({ success: false, message: 'Status must be APPROVED or REJECTED' });
    }

    const id = String(req.params.id);
    const request = await prisma.rentalRequest.findFirst({
      where: { id, property: { landlordId: req.user!.id } },
    });
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });
    if (request.status !== 'PENDING') {
      return res.status(409).json({ success: false, message: `Request is already ${request.status}` });
    }

    const updatedRequest = await prisma.rentalRequest.update({ where: { id }, data: { status } });
        await logActivity(req, {
      action: status === 'APPROVED' ? ACTIVITY.RENTAL_REQUEST_APPROVED : ACTIVITY.RENTAL_REQUEST_REJECTED,
      entityType: 'RENTAL_REQUEST',
      entityId: id,
      rentalRequestId: id,
      metadata: { propertyId: request.propertyId, tenantId: request.tenantId },
    });
    res.status(200).json({ success: true, message: `Request status updated to ${status}`, data: updatedRequest });
  } catch (error) { next(error); }
};

export const getLandlordProperties = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const properties = await prisma.property.findMany({
      where: { landlordId: req.user!.id },
      include: { category: true },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: properties });
  } catch (error) { next(error); }
};
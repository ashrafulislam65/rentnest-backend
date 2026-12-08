import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

export const getAllProperties = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { location, priceMin, priceMax, categoryId, amenities } = req.query;
    const filters: any = { isAvailable: true };

    if (location) filters.location = { contains: String(location), mode: 'insensitive' };
    if (categoryId) filters.categoryId = String(categoryId);

    const min = Number(priceMin);
    const max = Number(priceMax);
    if ((priceMin && !Number.isNaN(min)) || (priceMax && !Number.isNaN(max))) {
      filters.price = {};
      if (priceMin && !Number.isNaN(min)) filters.price.gte = min;
      if (priceMax && !Number.isNaN(max)) filters.price.lte = max;
    }
    if (amenities) {
      filters.amenities = { hasEvery: String(amenities).split(',').map((a) => a.trim()).filter(Boolean) };
    }

    const properties = await prisma.property.findMany({
      where: filters,
      include: { category: true },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: properties });
  } catch (error) { next(error); }
};

export const getPropertyById = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const property = await prisma.property.findUnique({
      where: { id: String(req.params.id) },
      include: {
        category: true,
        landlord: { select: { id: true, name: true, avatar: true } },
        reviews: {
          include: { tenant: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!property) return res.status(404).json({ success: false, message: 'Property not found' });
    res.status(200).json({ success: true, data: property });
  } catch (error) { next(error); }
};

export const getCategories = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const categories = await prisma.category.findMany({ orderBy: { name: 'asc' } });
    res.status(200).json({ success: true, data: categories });
  } catch (error) { next(error); }
};
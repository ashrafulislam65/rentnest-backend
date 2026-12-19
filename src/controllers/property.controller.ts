import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';

const PUBLIC_ROOM_SELECT = {
  id: true,
  name: true,
  price: true,
  capacity: true,
  hasAttachedBath: true,
  hasBalcony: true,
  isAvailable: true,
} as const;

// Unverified leaseholder listing kokhono public-e ashbe na
const VISIBLE: Prisma.PropertyWhereInput = {
  OR: [{ holderType: 'OWNER' }, { verificationStatus: 'VERIFIED' }],
};

export const getAllProperties = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { location, university, categoryId, priceMin, priceMax, amenities, genderPref } = req.query;

    const where: Prisma.PropertyWhereInput = { isAvailable: true, AND: [VISIBLE] };

    if (typeof location === 'string' && location.trim()) {
      where.location = { contains: location.trim(), mode: 'insensitive' };
    }
    if (typeof university === 'string' && university.trim()) {
      where.university = { contains: university.trim(), mode: 'insensitive' };
    }
    if (typeof categoryId === 'string' && categoryId) where.categoryId = categoryId;

    const min = Number(priceMin);
    const max = Number(priceMax);
    if ((priceMin && !Number.isNaN(min)) || (priceMax && !Number.isNaN(max))) {
      const price: Prisma.FloatFilter = {};
      if (priceMin && !Number.isNaN(min)) price.gte = min;
      if (priceMax && !Number.isNaN(max)) price.lte = max;
      where.price = price;
    }

    if (typeof amenities === 'string' && amenities.trim()) {
      where.amenities = { hasEvery: amenities.split(',').map((a) => a.trim()).filter(Boolean) };
    }
    if (genderPref === 'MALE' || genderPref === 'FEMALE') {
      where.genderPref = { in: ['ANY', genderPref] };
    }

    const properties = await prisma.property.findMany({
      where,
      include: {
        category: true,
        rooms: { select: PUBLIC_ROOM_SELECT, orderBy: { price: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: properties });
  } catch (error) {
    next(error);
  }
};

export const getPropertyById = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const property = await prisma.property.findFirst({
      where: { id: String(req.params.id), AND: [VISIBLE] },
      include: {
        category: true,
        landlord: { select: { id: true, name: true, avatar: true } },
        rooms: { select: PUBLIC_ROOM_SELECT, orderBy: { price: 'asc' } },
        reviews: {
          include: { tenant: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!property) {
      res.status(404).json({ success: false, message: 'Property not found' });
      return;
    }
    res.status(200).json({ success: true, data: property });
  } catch (error) {
    next(error);
  }
};

export const getCategories = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const categories = await prisma.category.findMany({ orderBy: { name: 'asc' } });
    res.status(200).json({ success: true, data: categories });
  } catch (error) {
    next(error);
  }
};
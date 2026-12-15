import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

const safeUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isBanned: true,
  avatar: true,
  createdAt: true,
} as const;

export const getAllUsers = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const users = await prisma.user.findMany({ select: safeUserSelect, orderBy: { createdAt: 'desc' } });
    res.status(200).json({ success: true, data: users });
  } catch (error) { next(error); }
};

export const toggleUserBan = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const isBanned = req.body?.isBanned;
    if (typeof isBanned !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isBanned must be true or false' });
    }
    if (id === req.user!.id) {
      return res.status(400).json({ success: false, message: 'You cannot change your own status' });
    }

    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, role: true } });
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });

    // Admins cannot touch other admins; nobody touches a super admin here
    const isSuper = req.user!.role === 'SUPER_ADMIN';
    if (target.role === 'SUPER_ADMIN' || (target.role === 'ADMIN' && !isSuper)) {
      return res.status(403).json({ success: false, message: 'You cannot change this account' });
    }

    const user = await prisma.user.update({
      where: { id },
      data: { isBanned },
      select: { id: true, name: true, email: true, role: true, isBanned: true },
    });

    await logActivity(req, {
      action: isBanned ? ACTIVITY.ADMIN_USER_BAN : ACTIVITY.ADMIN_USER_UNBAN,
      entityType: 'USER',
      entityId: id,
      metadata: { email: target.email },
    });

    res.status(200).json({ success: true, message: 'User status updated successfully', data: user });
  } catch (error) { next(error); }
};

export const getAllPropertiesAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const properties = await prisma.property.findMany({
      include: { category: true },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: properties });
  } catch (error) { next(error); }
};

export const getAllRentalsAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rentals = await prisma.rentalRequest.findMany({
      include: { property: true, tenant: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: rentals });
  } catch (error) { next(error); }
};

export const createCategory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const name = String(req.body.name ?? '').trim();
    if (name.length < 2) {
      return res.status(400).json({ success: false, message: 'Category name must be at least 2 characters' });
    }
    const category = await prisma.category.create({ data: { name } });
    await logActivity(req, { action: ACTIVITY.ADMIN_CATEGORY_CREATE, entityType: 'CATEGORY', entityId: category.id, metadata: { name } });
    res.status(201).json({ success: true, message: 'Category created', data: category });
  } catch (error) { next(error); }
};

export const updateCategory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const name = String(req.body.name ?? '').trim();
    if (name.length < 2) {
      return res.status(400).json({ success: false, message: 'Category name must be at least 2 characters' });
    }
    const category = await prisma.category.update({ where: { id: String(req.params.id) }, data: { name } });
    await logActivity(req, { action: ACTIVITY.ADMIN_CATEGORY_UPDATE, entityType: 'CATEGORY', entityId: category.id, metadata: { name } });
    res.status(200).json({ success: true, message: 'Category updated', data: category });
  } catch (error) { next(error); }
};

export const deleteCategory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const inUse = await prisma.property.count({ where: { categoryId: id } });
    if (inUse > 0) {
      return res.status(409).json({ success: false, message: 'This category is used by existing properties' });
    }
    await prisma.category.delete({ where: { id } });
    await logActivity(req, { action: ACTIVITY.ADMIN_CATEGORY_DELETE, entityType: 'CATEGORY', entityId: id });
    res.status(200).json({ success: true, message: 'Category deleted' });
  } catch (error) { next(error); }
};
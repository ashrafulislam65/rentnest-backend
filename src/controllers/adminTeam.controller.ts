import bcrypt from 'bcryptjs';
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/prisma.js';
import { PERMISSIONS } from '../config/permissions.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

const adminSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isBanned: true,
  permissions: true,
  createdAt: true,
} as const;

const permissionList = z.array(z.enum(PERMISSIONS));

const createSchema = z.object({
  name: z.string().min(2, 'Name is too short'),
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be 8+ characters'),
  permissions: permissionList.default([]),
});

const updateSchema = z.object({
  permissions: permissionList.optional(),
  isActive: z.boolean().optional(),
});

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export const listAdmins = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const admins = await prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: adminSelect,
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: admins });
  } catch (error) { next(error); }
};

export const createAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? 'Invalid input' });
    }
    const { name, email, password, permissions } = parsed.data;

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) return res.status(409).json({ success: false, message: 'This email is already registered' });

    const admin = await prisma.user.create({
      data: {
        name,
        email,
        password: await bcrypt.hash(password, 10),
        role: 'ADMIN',
        permissions,
        createdById: req.user!.id,
      },
      select: adminSelect,
    });

    await logActivity(req, {
      action: ACTIVITY.ADMIN_CREATE,
      entityType: 'USER',
      entityId: admin.id,
      metadata: { email, permissions },
    });

    res.status(201).json({ success: true, message: 'Admin created', data: admin });
  } catch (error) { next(error); }
};

export const updateAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message ?? 'Invalid input' });
    }
    const { permissions, isActive } = parsed.data;
    if (permissions === undefined && isActive === undefined) {
      return res.status(400).json({ success: false, message: 'Nothing to update' });
    }

    const id = String(req.params.id);
    const target = await prisma.user.findUnique({ where: { id }, select: adminSelect });
    if (!target || target.role !== 'ADMIN') {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }

    const admin = await prisma.user.update({
      where: { id },
      data: {
        permissions: permissions ?? undefined,
        isBanned: isActive === undefined ? undefined : !isActive,
      },
      select: adminSelect,
    });

    if (permissions && !sameSet(permissions, target.permissions)) {
      await logActivity(req, {
        action: ACTIVITY.ADMIN_PERMISSIONS_UPDATE,
        entityType: 'USER',
        entityId: id,
        metadata: { email: target.email, before: target.permissions, after: permissions },
      });
    }
    if (isActive !== undefined && target.isBanned === isActive) {
      await logActivity(req, {
        action: isActive ? ACTIVITY.ADMIN_ACTIVATE : ACTIVITY.ADMIN_DEACTIVATE,
        entityType: 'USER',
        entityId: id,
        metadata: { email: target.email },
      });
    }

    res.status(200).json({ success: true, message: 'Admin updated', data: admin });
  } catch (error) { next(error); }
};
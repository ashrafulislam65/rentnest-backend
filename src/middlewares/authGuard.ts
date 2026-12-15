import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import prisma from '../config/prisma.js';
import type { Permission } from '../config/permissions.js';

export const authGuard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { id?: string };
    if (!decoded.id) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, email: true, role: true, isBanned: true, permissions: true },
    });
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });
    if (user.isBanned) {
      return res.status(403).json({ success: false, message: 'Your account has been banned!' });
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ success: false, message: 'Unauthorized' });
  }
};

// SUPER_ADMIN can do everything an ADMIN can
export const authorizeRoles = (...roles: Role[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const role = req.user?.role;
    const allowed =
      !!role && (roles.includes(role) || (role === 'SUPER_ADMIN' && roles.includes('ADMIN')));
    if (!allowed) {
      return res.status(403).json({ success: false, message: 'Forbidden: Access Denied' });
    }
    next();
  };
};

// Sub-admins need the permission ticked by a super admin
export const requirePermission = (permission: Permission) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    const allowed =
      !!user && (user.role === 'SUPER_ADMIN' || (user.role === 'ADMIN' && user.permissions.includes(permission)));
    if (!allowed) {
      return res.status(403).json({ success: false, message: 'You do not have permission for this action' });
    }
    next();
  };
};

export const requireSuperAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (req.user?.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ success: false, message: 'Only the super admin can do this' });
  }
  next();
};
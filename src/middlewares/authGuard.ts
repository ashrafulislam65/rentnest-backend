import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import prisma from '../config/prisma.js';

export const authGuard = async (req: Request, res: Response, next: NextFunction) => {
  let userId: string;
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'Unauthorized' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { id: string };
    userId = decoded.id;
  } catch {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  try {
    // Always read role/ban status from the DB so a ban or role change applies immediately
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, isBanned: true },
    });
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });
    if (user.isBanned) {
      return res.status(403).json({ success: false, message: 'Your account has been banned!' });
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
};

export const authorizeRoles = (...roles: Role[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Access Denied' });
    }
    next();
  };
};
import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../config/prisma.js';

const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isBanned: true,
  avatar: true,
  createdAt: true,
} as const;

export const registerUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, email, password, role } = req.body;

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) return res.status(409).json({ success: false, message: 'Email already exists' });

    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { name, email, password: hashedPassword, role },
      select: publicUserSelect,
    });

    res.status(201).json({ success: true, message: 'User registered successfully', data: user });
  } catch (error) { next(error); }
};

export const loginUser = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
    if (user.isBanned) {
      return res.status(403).json({ success: false, message: 'Your account has been banned!' });
    }

    const token = jwt.sign({ id: user.id }, process.env.JWT_SECRET!, { expiresIn: '1d' });
    const { password: _password, ...safeUser } = user;

    res.status(200).json({ success: true, message: 'Login successful', data: { token, user: safeUser } });
  } catch (error) { next(error); }
};

export const getMe = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: publicUserSelect });
    res.status(200).json({ success: true, data: user });
  } catch (error) { next(error); }
};

export const updateProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, avatar } = req.body;
    const data: { name?: string; avatar?: string | null } = {};
    if (typeof name === 'string' && name.trim().length >= 2) data.name = name.trim();
    if (typeof avatar === 'string') data.avatar = avatar || null;

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data,
      select: publicUserSelect,
    });
    res.status(200).json({ success: true, message: 'Profile updated', data: user });
  } catch (error) { next(error); }
};
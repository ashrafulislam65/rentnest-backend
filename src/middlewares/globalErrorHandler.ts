import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

export const globalErrorHandler = (err: any, req: Request, res: Response, next: NextFunction) => {
  let statusCode: number = err.statusCode || 500;
  let message: string = err.message || 'Something went wrong!';
  let errorDetails: unknown = {};

  if (err instanceof ZodError) {
    statusCode = 400;
    message = err.issues[0]?.message ?? 'Validation failed';
    errorDetails = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002':
        statusCode = 409;
        message = 'A record with this value already exists';
        break;
      case 'P2025':
        statusCode = 404;
        message = 'Record not found';
        break;
      case 'P2003':
        statusCode = 409;
        message = 'This record is linked to other data and cannot be changed or deleted';
        break;
      default:
        statusCode = 400;
        message = 'Database request failed';
    }
  }

  if (statusCode >= 500) {
    console.error(err);
    if (process.env.NODE_ENV === 'production') message = 'Internal server error';
  }

  res.status(statusCode).json({ success: false, message, errorDetails });
};
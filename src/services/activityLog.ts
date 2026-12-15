import { Request } from 'express';
import { Prisma, Role } from '@prisma/client';
import prisma from '../config/prisma.js';

export const ACTIVITY = {
  AUTH_REGISTER: 'AUTH_REGISTER',
  AUTH_LOGIN: 'AUTH_LOGIN',
  AUTH_LOGIN_FAILED: 'AUTH_LOGIN_FAILED',
  PROFILE_UPDATE: 'PROFILE_UPDATE',
  PROPERTY_CREATE: 'PROPERTY_CREATE',
  PROPERTY_UPDATE: 'PROPERTY_UPDATE',
  PROPERTY_DELETE: 'PROPERTY_DELETE',
  RENTAL_REQUEST_CREATE: 'RENTAL_REQUEST_CREATE',
  RENTAL_REQUEST_APPROVED: 'RENTAL_REQUEST_APPROVED',
  RENTAL_REQUEST_REJECTED: 'RENTAL_REQUEST_REJECTED',
  PAYMENT_INTENT_CREATE: 'PAYMENT_INTENT_CREATE',
  PAYMENT_SUCCESS: 'PAYMENT_SUCCESS',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  PAYMENT_CONFIRM_FAILED: 'PAYMENT_CONFIRM_FAILED',
  PAYMENT_CONFIRM_ERROR: 'PAYMENT_CONFIRM_ERROR',
  INVOICE_VIEW: 'INVOICE_VIEW',
  REVIEW_CREATE: 'REVIEW_CREATE',
  ADMIN_USER_BAN: 'ADMIN_USER_BAN',
  ADMIN_USER_UNBAN: 'ADMIN_USER_UNBAN',
  ADMIN_CATEGORY_CREATE: 'ADMIN_CATEGORY_CREATE',
  ADMIN_CATEGORY_UPDATE: 'ADMIN_CATEGORY_UPDATE',
  ADMIN_CATEGORY_DELETE: 'ADMIN_CATEGORY_DELETE',
  ADMIN_CREATE: 'ADMIN_CREATE',
  ADMIN_PERMISSIONS_UPDATE: 'ADMIN_PERMISSIONS_UPDATE',
  ADMIN_ACTIVATE: 'ADMIN_ACTIVATE',
  ADMIN_DEACTIVATE: 'ADMIN_DEACTIVATE',
  ROOM_CREATE: 'ROOM_CREATE',
  ROOM_UPDATE: 'ROOM_UPDATE',
  ROOM_DELETE: 'ROOM_DELETE',
  LEASE_RESUBMIT: 'LEASE_RESUBMIT',
  LISTING_VERIFIED: 'LISTING_VERIFIED',
  LISTING_REJECTED: 'LISTING_REJECTED',
} as const;

export type ActivityAction = (typeof ACTIVITY)[keyof typeof ACTIVITY];

interface LogInput {
  action: ActivityAction;
  /** Defaults to the logged-in user (req.user). Pass it for login/register, where req.user is not set yet. */
  userId?: string | null;
  role?: Role | null;
  entityType?: 'USER' | 'PROPERTY' | 'RENTAL_REQUEST' | 'PAYMENT' | 'REVIEW' | 'CATEGORY';
  entityId?: string;
  /** Set on every rental/payment event so one query returns the whole story of a rental. */
  rentalRequestId?: string;
  status?: 'SUCCESS' | 'FAILED';
  metadata?: Record<string, unknown>;
}

// Never store secrets, even by accident
const SENSITIVE_KEY = /password|token|secret|authorization|card|cvc|cvv/i;

function cleanMetadata(meta?: Record<string, unknown>): Prisma.InputJsonObject | undefined {
  if (!meta) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (!SENSITIVE_KEY.test(key)) out[key] = value;
  }
  return out as Prisma.InputJsonObject;
}

function clientIp(req: Request): string | undefined {
  const netlify = req.headers['x-nf-client-connection-ip'];
  if (typeof netlify === 'string') return netlify;
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0]?.trim();
  return req.ip;
}

/**
 * Writes one activity row. It never throws: a logging problem must not break
 * the user's request. Always `await` it before sending the response, because
 * serverless hosts can stop the function as soon as the response is sent.
 */
export async function logActivity(req: Request, input: LogInput): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        userId: input.userId === undefined ? (req.user?.id ?? null) : input.userId,
        role: input.role === undefined ? (req.user?.role ?? null) : input.role,
        action: input.action,
        status: input.status ?? 'SUCCESS',
        entityType: input.entityType,
        entityId: input.entityId,
        rentalRequestId: input.rentalRequestId,
        metadata: cleanMetadata(input.metadata),
        ip: clientIp(req),
        userAgent: req.headers['user-agent']?.slice(0, 300),
      },
    });
  } catch (error) {
    console.error('Failed to write activity log', error);
  }
}
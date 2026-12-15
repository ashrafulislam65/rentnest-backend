import { Request, Response, NextFunction } from 'express';
import Stripe from 'stripe';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';
import { ACTIVITY, logActivity } from '../services/activityLog.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export const createPaymentIntent = async (req: Request, res: Response, next: NextFunction) => {
  const rentalRequestId = String(req.body?.rentalRequestId ?? '');
  try {
    const rental = await prisma.rentalRequest.findUnique({
      where: { id: rentalRequestId },
      include: { property: true, payment: true, room: true },
    });

    if (!rental || rental.tenantId !== req.user!.id) {
      await logActivity(req, {
        action: ACTIVITY.PAYMENT_INTENT_CREATE,
        status: 'FAILED',
        entityType: 'RENTAL_REQUEST',
        entityId: rentalRequestId,
        rentalRequestId,
        metadata: { reason: 'rental_not_found_or_not_owner' },
      });
      return res.status(404).json({ success: false, message: 'Rental request not found' });
    }
    if (rental.status !== 'APPROVED' || rental.payment) {
      await logActivity(req, {
        action: ACTIVITY.PAYMENT_INTENT_CREATE,
        status: 'FAILED',
        entityType: 'RENTAL_REQUEST',
        entityId: rental.id,
        rentalRequestId: rental.id,
        metadata: { reason: 'not_approved_or_already_paid', rentalStatus: rental.status },
      });
      return res.status(400).json({ success: false, message: 'Rental request is not approved for payment' });
    }

    const unitPrice = rental.room?.price ?? rental.property.price;
    const amount = Math.round(unitPrice * 100);
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: 'usd',
      metadata: { rentalRequestId: rental.id, tenantId: req.user!.id },
    });

    await logActivity(req, {
      action: ACTIVITY.PAYMENT_INTENT_CREATE,
      entityType: 'RENTAL_REQUEST',
      entityId: rental.id,
      rentalRequestId: rental.id,
      metadata: { paymentIntentId: paymentIntent.id, amount: amount / 100, currency: 'usd' },
    });

    res.status(200).json({ success: true, data: { clientSecret: paymentIntent.client_secret } });
  } catch (error) {
    await logActivity(req, {
      action: ACTIVITY.PAYMENT_INTENT_CREATE,
      status: 'FAILED',
      entityType: 'RENTAL_REQUEST',
      entityId: rentalRequestId,
      rentalRequestId,
      metadata: { reason: 'server_error', error: error instanceof Error ? error.message : 'unknown' },
    });
    next(error);
  }
};

// The browser calls this when Stripe declines the card, so failed attempts are visible to support
export const reportPaymentFailure = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rentalRequestId = String(req.body?.rentalRequestId ?? '');
    const rental = await prisma.rentalRequest.findFirst({
      where: { id: rentalRequestId, tenantId: req.user!.id },
      select: { id: true },
    });
    if (!rental) return res.status(404).json({ success: false, message: 'Rental request not found' });

    await logActivity(req, {
      action: ACTIVITY.PAYMENT_FAILED,
      status: 'FAILED',
      entityType: 'RENTAL_REQUEST',
      entityId: rental.id,
      rentalRequestId: rental.id,
      metadata: {
        reason: String(req.body?.reason ?? '').slice(0, 200),
        code: String(req.body?.code ?? '').slice(0, 60),
      },
    });

    res.status(201).json({ success: true, message: 'Recorded' });
  } catch (error) { next(error); }
};

export const confirmPayment = async (req: Request, res: Response, next: NextFunction) => {
  const rentalRequestId = String(req.body?.rentalRequestId ?? '');
  const transactionId = String(req.body?.transactionId ?? '');
  try {
    const rental = await prisma.rentalRequest.findUnique({
      where: { id: rentalRequestId },
      include: { payment: true },
    });
    if (!rental || rental.tenantId !== req.user!.id) {
      await logActivity(req, {
        action: ACTIVITY.PAYMENT_CONFIRM_FAILED,
        status: 'FAILED',
        entityType: 'RENTAL_REQUEST',
        entityId: rentalRequestId,
        rentalRequestId,
        metadata: { reason: 'rental_not_found_or_not_owner', transactionId },
      });
      return res.status(404).json({ success: false, message: 'Rental request not found' });
    }
    if (rental.payment) {
      // Already confirmed (e.g. double submit) - return it instead of failing
      return res.status(200).json({ success: true, message: 'Payment already confirmed', data: rental.payment });
    }
    if (rental.status !== 'APPROVED') {
      await logActivity(req, {
        action: ACTIVITY.PAYMENT_CONFIRM_FAILED,
        status: 'FAILED',
        entityType: 'RENTAL_REQUEST',
        entityId: rental.id,
        rentalRequestId: rental.id,
        metadata: { reason: 'not_approved', rentalStatus: rental.status, transactionId },
      });
      return res.status(400).json({ success: false, message: 'Rental request is not approved for payment' });
    }

    // Never trust the client: verify the payment with Stripe
    const intent = await stripe.paymentIntents.retrieve(transactionId);
    if (intent.status !== 'succeeded' || intent.metadata.rentalRequestId !== rental.id) {
      await logActivity(req, {
        action: ACTIVITY.PAYMENT_CONFIRM_FAILED,
        status: 'FAILED',
        entityType: 'RENTAL_REQUEST',
        entityId: rental.id,
        rentalRequestId: rental.id,
        metadata: { reason: 'stripe_verification_failed', transactionId, stripeStatus: intent.status },
      });
      return res.status(400).json({ success: false, message: 'Payment could not be verified' });
    }

    const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const payment = await tx.payment.create({
        data: {
          rentalRequestId: rental.id,
          amount: intent.amount_received / 100,
          transactionId: intent.id,
          method: 'Stripe',
          status: 'COMPLETED',
          paidAt: new Date(),
        },
      });

      await tx.rentalRequest.update({ where: { id: rental.id }, data: { status: 'ACTIVE' } });
      return payment;
    }, { maxWait: 10000, timeout: 15000 });

    await logActivity(req, {
      action: ACTIVITY.PAYMENT_SUCCESS,
      entityType: 'PAYMENT',
      entityId: result.id,
      rentalRequestId: rental.id,
      metadata: { paymentId: result.id, transactionId: intent.id, amount: result.amount },
    });

    res.status(200).json({ success: true, message: 'Payment confirmed successfully', data: result });
  } catch (error) {
    // Most important case for support: the card may be charged but our database was not updated
    await logActivity(req, {
      action: ACTIVITY.PAYMENT_CONFIRM_ERROR,
      status: 'FAILED',
      entityType: 'RENTAL_REQUEST',
      entityId: rentalRequestId,
      rentalRequestId,
      metadata: { transactionId, error: error instanceof Error ? error.message : 'unknown' },
    });
    next(error);
  }
};

export const getMyPayments = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const payments = await prisma.payment.findMany({
      where: { rentalRequest: { tenantId: req.user!.id } },
      include: { rentalRequest: { include: { property: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.status(200).json({ success: true, data: payments });
  } catch (error) { next(error); }
};

export const getPaymentById = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: String(req.params.id) },
      include: { rentalRequest: { include: { property: true } } },
    });

    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found' });

    if (payment.rentalRequest.tenantId !== req.user!.id) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this payment' });
    }

    res.status(200).json({ success: true, data: payment });
  } catch (error) { next(error); }
};

export const getInvoice = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: String(req.params.id) },
      include: {
        rentalRequest: {
          include: {
            room: true,
            tenant: { select: { id: true, name: true, email: true } },
            property: {
              include: { landlord: { select: { id: true, name: true, email: true } } },
            },
          },
        },
      },
    });

    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found' });

    const rental = payment.rentalRequest;
    const allowed =
      req.user!.role === 'ADMIN' ||
      req.user!.role === 'SUPER_ADMIN' ||
      rental.tenantId === req.user!.id ||
      rental.property.landlordId === req.user!.id;
    if (!allowed) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this invoice' });
    }
    if (payment.status !== 'COMPLETED') {
      return res.status(400).json({ success: false, message: 'Invoice is available after payment is completed' });
    }

    const issuedAt = payment.paidAt ?? payment.createdAt;
    const invoiceNumber = `RN-${issuedAt.toISOString().slice(0, 10).replace(/-/g, '')}-${payment.id
      .slice(0, 8)
      .toUpperCase()}`;

    await logActivity(req, {
      action: ACTIVITY.INVOICE_VIEW,
      entityType: 'PAYMENT',
      entityId: payment.id,
      rentalRequestId: rental.id,
      metadata: { invoiceNumber },
    });

    res.status(200).json({
      success: true,
      data: {
        invoiceNumber,
        issuedAt,
        status: 'PAID',
        currency: 'USD',
        paymentMethod: payment.method,
        transactionId: payment.transactionId,
        tenant: rental.tenant,
        landlord: rental.property.landlord,
        property: {
          id: rental.property.id,
          title: rental.property.title,
          location: rental.property.location,
        },
        period: { startDate: rental.startDate, endDate: rental.endDate },
        items: [
          {
            description: `Rent for ${rental.property.title}${rental.room ? ` - ${rental.room.name}` : ''}`,
            quantity: 1,
            unitPrice: payment.amount,
            total: payment.amount,
          },
        ],
        subtotal: payment.amount,
        total: payment.amount,
      },
    });
  } catch (error) { next(error); }
};
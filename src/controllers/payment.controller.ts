import { Request, Response, NextFunction } from 'express';
import Stripe from 'stripe';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export const createPaymentIntent = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rentalRequestId } = req.body;
    const rental = await prisma.rentalRequest.findUnique({
      where: { id: String(rentalRequestId) },
      include: { property: true, payment: true },
    });

    if (!rental || rental.tenantId !== req.user!.id) {
      return res.status(404).json({ success: false, message: 'Rental request not found' });
    }
    if (rental.status !== 'APPROVED' || rental.payment) {
      return res.status(400).json({ success: false, message: 'Rental request is not approved for payment' });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(rental.property.price * 100),
      currency: 'usd',
      metadata: { rentalRequestId: rental.id, tenantId: req.user!.id },
    });

    res.status(200).json({ success: true, data: { clientSecret: paymentIntent.client_secret } });
  } catch (error) { next(error); }
};

export const confirmPayment = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rentalRequestId, transactionId } = req.body;

    const rental = await prisma.rentalRequest.findUnique({
      where: { id: String(rentalRequestId) },
      include: { payment: true },
    });
    if (!rental || rental.tenantId !== req.user!.id) {
      return res.status(404).json({ success: false, message: 'Rental request not found' });
    }
    if (rental.payment) {
      // Already confirmed (e.g. double submit) - return it instead of failing
      return res.status(200).json({ success: true, message: 'Payment already confirmed', data: rental.payment });
    }
    if (rental.status !== 'APPROVED') {
      return res.status(400).json({ success: false, message: 'Rental request is not approved for payment' });
    }

    // Never trust the client: verify the payment with Stripe
    const intent = await stripe.paymentIntents.retrieve(String(transactionId));
    if (intent.status !== 'succeeded' || intent.metadata.rentalRequestId !== rental.id) {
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

    res.status(200).json({ success: true, message: 'Payment confirmed successfully', data: result });
  } catch (error) { next(error); }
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
            description: `Rent for ${rental.property.title}`,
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
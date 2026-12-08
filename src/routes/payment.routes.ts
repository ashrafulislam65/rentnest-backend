import express from 'express';
import {
  createPaymentIntent,
  confirmPayment,
  reportPaymentFailure,
  getMyPayments,
  getPaymentById,
  getInvoice,
} from '../controllers/payment.controller.js';
import { authGuard } from '../middlewares/authGuard.js';

const router = express.Router();

router.post('/create', authGuard, createPaymentIntent);
router.post('/confirm', authGuard, confirmPayment);
router.post('/report-failure', authGuard, reportPaymentFailure);
router.get('/', authGuard, getMyPayments);
router.get('/:id/invoice', authGuard, getInvoice);
router.get('/:id', authGuard, getPaymentById);

export const paymentRoutes = router;
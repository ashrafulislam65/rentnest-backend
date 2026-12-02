import express from 'express';
import {
  createProperty,
  deleteProperty,
  getLandlordProperties,
  getLandlordRequests,
  handleRentalRequest,
  updateProperty,
} from '../controllers/landlord.controller.js';
import { authGuard, authorizeRoles } from '../middlewares/authGuard.js';
import { validateRequest } from '../middlewares/validateRequest.js';
import { createPropertyValidation, updatePropertyValidation } from '../validations/property.validation.js';

const router = express.Router();

router.use(authGuard, authorizeRoles('LANDLORD'));

router.get('/properties', getLandlordProperties);
router.post('/properties', validateRequest(createPropertyValidation), createProperty);
router.put('/properties/:id', validateRequest(updatePropertyValidation), updateProperty);
router.delete('/properties/:id', deleteProperty);
router.get('/requests', getLandlordRequests);
router.patch('/requests/:id', handleRentalRequest);

export const landlordRoutes = router;
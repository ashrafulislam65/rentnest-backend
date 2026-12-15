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
import { addRoom, updateRoom, deleteRoom, getMyLease, resubmitLease } from '../controllers/room.controller.js';

const router = express.Router();

router.use(authGuard, authorizeRoles('LANDLORD'));
router.post('/properties/:id/rooms', addRoom);
router.put('/rooms/:roomId', updateRoom);
router.delete('/rooms/:roomId', deleteRoom);
router.get('/properties/:id/lease', getMyLease);
router.put('/properties/:id/lease', resubmitLease);
router.get('/properties', getLandlordProperties);
router.post('/properties', validateRequest(createPropertyValidation), createProperty);
router.put('/properties/:id', validateRequest(updatePropertyValidation), updateProperty);
router.delete('/properties/:id', deleteProperty);
router.get('/requests', getLandlordRequests);
router.patch('/requests/:id', handleRentalRequest);


export const landlordRoutes = router;
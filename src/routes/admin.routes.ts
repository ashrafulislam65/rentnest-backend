import express from 'express';
import {
  getAllUsers,
  toggleUserBan,
  getAllPropertiesAdmin,
  getAllRentalsAdmin,
  createCategory,
  updateCategory,
  deleteCategory,
} from '../controllers/admin.controller.js';
import { getLogs, getRentalTimeline } from '../controllers/activity.controller.js';
import { listAdmins, createAdmin, updateAdmin } from '../controllers/adminTeam.controller.js';
import { authGuard, authorizeRoles, requirePermission, requireSuperAdmin } from '../middlewares/authGuard.js';
import { getListingsForReview, reviewListing } from '../controllers/listing.controller.js';
const router = express.Router();
router.use(authGuard, authorizeRoles('ADMIN'));

router.get('/users', requirePermission('MANAGE_USERS'), getAllUsers);
router.patch('/users/:id/ban', requirePermission('MANAGE_USERS'), toggleUserBan);

router.get('/properties', requirePermission('MANAGE_PROPERTIES'), getAllPropertiesAdmin);

router.get('/rentals', requirePermission('VIEW_RENTALS'), getAllRentalsAdmin);
router.get('/rentals/:id/timeline', requirePermission('VIEW_LOGS'), getRentalTimeline);

router.get('/logs', requirePermission('VIEW_LOGS'), getLogs);
router.get('/listings', requirePermission('VERIFY_LISTINGS'), getListingsForReview);
router.patch('/listings/:id/review', requirePermission('VERIFY_LISTINGS'), reviewListing);

router.post('/categories', requirePermission('MANAGE_CATEGORIES'), createCategory);
router.put('/categories/:id', requirePermission('MANAGE_CATEGORIES'), updateCategory);
router.delete('/categories/:id', requirePermission('MANAGE_CATEGORIES'), deleteCategory);

// Super admin only: manage the admin team
router.get('/admins', requireSuperAdmin, listAdmins);
router.post('/admins', requireSuperAdmin, createAdmin);
router.patch('/admins/:id', requireSuperAdmin, updateAdmin);

export const adminRoutes = router;
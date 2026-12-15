export const PERMISSIONS = [
    'MANAGE_USERS',
    'MANAGE_PROPERTIES',
    'VIEW_RENTALS',
    'MANAGE_CATEGORIES',
    'VIEW_LOGS',
    'VERIFY_LISTINGS',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
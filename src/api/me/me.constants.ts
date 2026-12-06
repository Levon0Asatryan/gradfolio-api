import type { Auth0Management } from '../../core/auth0/management-client.js';

/** Injection token for the Management API client (verification emails), or null without the M2M application. */
export const AUTH0_MANAGEMENT = Symbol('AUTH0_MANAGEMENT');
export type AuthManagementOrNull = Auth0Management | null;

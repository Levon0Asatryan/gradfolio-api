import { SetMetadata } from '@nestjs/common';
import { ALLOW_UNVERIFIED_EMAIL } from '../auth.constants.js';

/**
 * The route may be called by an email/password sign-up that has not confirmed its
 * address (VER-API). This decorator is the allowlist: every other authenticated
 * route answers 403 EMAIL_NOT_VERIFIED to such a caller.
 *
 * Only what the frontend's `/verify-email` page needs belongs here. Today that
 * page makes no API call (Continue is a fresh sign-in, Sign out is `/auth/logout`),
 * so the only entry is the resend-confirmation-email endpoint,
 * `POST /v1/me/verification-email`, when it is added (NEW-1).
 */
export const AllowUnverifiedEmail = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ALLOW_UNVERIFIED_EMAIL, true);

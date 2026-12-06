import { Controller, Post, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../api/auth/auth.constants.js';

/** Stands in for NEW-1's `POST /v1/me/verification-email`, the one route an unconfirmed sign-up may call. */
@Controller('me')
export class VerificationEmailProbeController {
  @Post('verification-email')
  resend(@Req() req: AuthenticatedRequest): { sub: string | undefined } {
    return { sub: req.auth?.sub };
  }
}

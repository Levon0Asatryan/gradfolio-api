import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IntegrationUnavailableError } from '../../../core/auth0/errors.js';
import { APP_CONFIG } from '../../../core/config/config.module.js';
import type { AppConfig } from '../../../core/config/schema.js';
import { ConflictError } from '../../../core/errors/app-error.js';
import type { UserRow } from '../../users/repositories/user.repository.js';
import { AUTH0_MANAGEMENT, type AuthManagementOrNull } from '../me.constants.js';

/**
 * Resends the sign-up confirmation email (NEW-1). Only an `auth0|` (database)
 * login has an email Auth0 itself confirms; a social login's is vouched for by
 * its provider. Neither the address nor any token is logged: Auth0 holds the
 * address and sends to it, we pass only the `sub`.
 */
@Injectable()
export class VerificationEmailService {
  constructor(
    @Inject(AUTH0_MANAGEMENT) private readonly management: AuthManagementOrNull,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    @InjectPinoLogger(VerificationEmailService.name) private readonly logger: PinoLogger,
  ) {}

  /**
   * `tokenVerified` is the access token's own claim, which is fresher than the
   * stored row right after the person confirmed. Either one saying "verified"
   * means no Auth0 call.
   */
  async resend(user: UserRow, tokenVerified: boolean): Promise<void> {
    if (!user.auth0Id.startsWith('auth0|')) {
      throw new ConflictError(
        'VERIFICATION_NOT_APPLICABLE',
        'this login type has no email confirmation to resend',
      );
    }
    if (user.emailVerified || tokenVerified) {
      throw new ConflictError('EMAIL_ALREADY_VERIFIED', 'the email is already confirmed');
    }
    if (this.management === null) {
      throw new IntegrationUnavailableError('auth0 management api not configured');
    }
    await this.management.sendVerificationEmail(user.auth0Id, this.cfg.AUTH0_CLIENT_ID);
    this.logger.info({ userId: user.id }, 'verification email requested');
  }
}

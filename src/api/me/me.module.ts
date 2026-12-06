import { Module } from '@nestjs/common';
import { Auth0ManagementClient } from '../../core/auth0/management-client.js';
import { APP_CONFIG } from '../../core/config/config.module.js';
import type { AppConfig } from '../../core/config/schema.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { AUTH0_MANAGEMENT, type AuthManagementOrNull } from './me.constants.js';
import { MeController } from './me.controller.js';
import { AccountService } from './services/account.service.js';
import { OnboardingService } from './services/onboarding.service.js';
import { VerificationEmailService } from './services/verification-email.service.js';

/**
 * The Management API client for verification emails needs only the M2M
 * application (not GitHub's credentials); null without it. It is its own
 * instance, so it has its own token and queue next to GitHub connect's.
 */
export function createManagement(cfg: AppConfig): AuthManagementOrNull {
  if (cfg.AUTH0_M2M_CLIENT_ID === undefined || cfg.AUTH0_M2M_CLIENT_SECRET === undefined) {
    return null;
  }
  return new Auth0ManagementClient({
    issuer: cfg.AUTH0_ISSUER_BASE_URL,
    clientId: cfg.AUTH0_M2M_CLIENT_ID,
    clientSecret: cfg.AUTH0_M2M_CLIENT_SECRET,
    timeoutMs: cfg.AUTH0_MANAGEMENT_TIMEOUT_MS,
    spacingMs: cfg.AUTH0_MANAGEMENT_SPACING_MS,
  });
}

@Module({
  imports: [IntegrationsModule],
  controllers: [MeController],
  providers: [
    OnboardingService,
    AccountService,
    VerificationEmailService,
    { provide: AUTH0_MANAGEMENT, inject: [APP_CONFIG], useFactory: createManagement },
  ],
})
export class MeModule {}

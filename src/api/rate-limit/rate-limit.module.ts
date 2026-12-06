import { type ExecutionContext, Module } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { seconds, ThrottlerModule, type ThrottlerOptions } from '@nestjs/throttler';
import { APP_CONFIG } from '../../core/config/config.module.js';
import type { AppConfig } from '../../core/config/schema.js';
import type { AuthenticatedRequest } from '../auth/auth.constants.js';
import { RATE_BUDGET, type RateBudgetName } from './rate-limit.constants.js';
import { identify, secretDigests } from './utils/client-identity.js';

const reflector = new Reflector();

/** A named budget applies only where a route opted in with @RateBudget(name). */
function onlyWhereOptedIn(name: RateBudgetName): ThrottlerOptions['skipIf'] {
  return (ctx) =>
    reflector.getAllAndOverride<RateBudgetName | undefined>(RATE_BUDGET, [
      ctx.getHandler(),
      ctx.getClass(),
    ]) !== name;
}

/**
 * In-memory budgets: exact for the one api process this project runs (Q9); a
 * second instance would need shared storage. The throttler measures `ttl` in
 * milliseconds.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) => {
        const ttl = seconds(cfg.RATE_LIMIT_WINDOW_S);
        const secrets = secretDigests(cfg.PROXY_SHARED_SECRETS);
        // An anonymous caller with no vouched-for address shares one counter with
        // every other such visitor, so it gets the higher number (plan §2.4).
        const limitFor = (normal: number, shared: number) => (ctx: ExecutionContext) =>
          identify(ctx.switchToHttp().getRequest<AuthenticatedRequest>(), secrets).kind ===
          'address'
            ? shared
            : normal;
        return {
          // The guard sends Retry-After itself; the per-budget headers would
          // name each budget (`X-RateLimit-Limit-search`).
          setHeaders: false,
          throttlers: [
            {
              name: 'default',
              ttl,
              limit: limitFor(cfg.RATE_LIMIT_DEFAULT, cfg.RATE_LIMIT_DEFAULT_SHARED),
            },
            {
              name: 'search',
              ttl,
              limit: limitFor(cfg.RATE_LIMIT_SEARCH, cfg.RATE_LIMIT_SEARCH_SHARED),
              skipIf: onlyWhereOptedIn('search'),
            },
            {
              name: 'suggest',
              ttl,
              limit: limitFor(cfg.RATE_LIMIT_SUGGEST, cfg.RATE_LIMIT_SUGGEST_SHARED),
              skipIf: onlyWhereOptedIn('suggest'),
            },
            {
              name: 'browse',
              ttl,
              limit: limitFor(cfg.RATE_LIMIT_BROWSE, cfg.RATE_LIMIT_BROWSE_SHARED),
              skipIf: onlyWhereOptedIn('browse'),
            },
            {
              name: 'import',
              ttl,
              limit: cfg.RATE_LIMIT_IMPORT,
              skipIf: onlyWhereOptedIn('import'),
            },
            { name: 'ai', ttl, limit: cfg.RATE_LIMIT_AI, skipIf: onlyWhereOptedIn('ai') },
            { name: 'pdf', ttl, limit: cfg.RATE_LIMIT_PDF, skipIf: onlyWhereOptedIn('pdf') },
            { name: 'email', ttl, limit: cfg.RATE_LIMIT_EMAIL, skipIf: onlyWhereOptedIn('email') },
            // Two windows on one budget: a route that opts in is held to both.
            {
              name: 'verification',
              ttl: seconds(60),
              limit: cfg.RATE_LIMIT_VERIFICATION_PER_MINUTE,
              skipIf: onlyWhereOptedIn('verification'),
            },
            {
              name: 'verificationDaily',
              ttl: seconds(86_400),
              limit: cfg.RATE_LIMIT_VERIFICATION_PER_DAY,
              skipIf: onlyWhereOptedIn('verification'),
            },
            {
              name: 'lookup',
              ttl,
              limit: cfg.RATE_LIMIT_LOOKUP,
              skipIf: onlyWhereOptedIn('lookup'),
            },
            {
              name: 'upload',
              ttl,
              limit: cfg.RATE_LIMIT_UPLOAD,
              skipIf: onlyWhereOptedIn('upload'),
            },
            {
              name: 'linkedin',
              ttl,
              limit: cfg.RATE_LIMIT_LINKEDIN,
              skipIf: onlyWhereOptedIn('linkedin'),
            },
            {
              name: 'integration',
              ttl,
              limit: cfg.RATE_LIMIT_INTEGRATION,
              skipIf: onlyWhereOptedIn('integration'),
            },
          ],
        };
      },
    }),
  ],
})
export class RateLimitModule {}

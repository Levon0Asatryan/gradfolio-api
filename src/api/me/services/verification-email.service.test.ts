import { describe, expect, it, vi } from 'vitest';
import type { PinoLogger } from 'nestjs-pino';
import type { Auth0Management } from '../../../core/auth0/management-client.js';
import type { AppConfig } from '../../../core/config/schema.js';
import type { UserRow } from '../../users/repositories/user.repository.js';
import { VerificationEmailService } from './verification-email.service.js';

const logger = { info: () => undefined } as unknown as PinoLogger;
const cfg = { AUTH0_CLIENT_ID: 'spa' } as AppConfig;
const user = (over: Partial<UserRow>) =>
  ({ id: 'u1', auth0Id: 'auth0|a', emailVerified: false, ...over }) as UserRow;
const make = () => {
  const send = vi.fn(() => Promise.resolve());
  const service = new VerificationEmailService(
    { sendVerificationEmail: send } as unknown as Auth0Management,
    cfg,
    logger,
  );
  return { service, send };
};

describe('VerificationEmailService.resend', () => {
  it('sends for an unconfirmed auth0| user', async () => {
    const { service, send } = make();
    await service.resend(user({}), false);
    expect(send).toHaveBeenCalledWith('auth0|a', 'spa');
  });

  it('the stored row saying verified is enough to refuse, whatever the token says', async () => {
    const { service, send } = make();
    await expect(service.resend(user({ emailVerified: true }), false)).rejects.toMatchObject({
      code: 'EMAIL_ALREADY_VERIFIED',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('the token saying verified is enough to refuse, whatever the stored row says', async () => {
    const { service, send } = make();
    await expect(service.resend(user({}), true)).rejects.toMatchObject({
      code: 'EMAIL_ALREADY_VERIFIED',
    });
    expect(send).not.toHaveBeenCalled();
  });
});

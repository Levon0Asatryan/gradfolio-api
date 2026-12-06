import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, captureLogs, stubDb } from '../../../testing/app.js';
import { testConfig } from '../../../testing/database.js';
import { installFakeAuth0, type FakeAuth0 } from '../../../testing/fake-auth0.js';
import { startTestTenant, type TestTenant } from '../../../testing/jwks.js';

/**
 * POST /v1/me/verification-email through the whole pipeline, with the fake
 * Management API over real HTTP (src/testing/fake-auth0.ts), no database.
 */

let tenant: TestTenant;
let fake: FakeAuth0;
let app: NestExpressApplication | undefined;
const logs = captureLogs();

beforeAll(async () => {
  tenant = await startTestTenant();
  fake = installFakeAuth0(tenant);
});
afterAll(() => tenant.close());
beforeEach(() => {
  fake.calls.length = 0;
  fake.users.clear();
  fake.tokenStatus = 200;
  delete fake.verificationStatus;
  fake.failureHeaders = {};
});
afterEach(async () => {
  logs.clear();
  await app?.close();
  app = undefined;
});

async function start(env: NodeJS.ProcessEnv = {}, withM2m = true) {
  app = await buildApp(
    testConfig({
      LOG_LEVEL: 'info',
      AUTH0_ISSUER_BASE_URL: tenant.issuer,
      AUTH0_AUDIENCE: tenant.audience,
      AUTH0_CLIENT_ID: 'spa-client',
      ...(withM2m
        ? { AUTH0_M2M_CLIENT_ID: fake.clientId, AUTH0_M2M_CLIENT_SECRET: fake.clientSecret }
        : {}),
      AUTH0_MANAGEMENT_SPACING_MS: '0',
      AUTH0_MANAGEMENT_TIMEOUT_MS: '2000',
      ...env,
    }),
    stubDb(),
    { logs },
  );
  return request(app.getHttpServer());
}

const as = async (sub: string, emailVerified?: boolean) => ({
  Authorization: `Bearer ${await tenant.sign({
    sub,
    profile: {
      email: 'secret.person@example.com',
      ...(emailVerified === undefined ? {} : { email_verified: emailVerified }),
    },
  })}`,
});
const jobs = () => fake.callsTo('/api/v2/jobs/');

describe('POST /v1/me/verification-email', () => {
  it('asks Auth0 to resend the confirmation for an unconfirmed auth0| user: 202', async () => {
    fake.withUser('auth0|ani');
    const http = await start();
    const res = await http
      .post('/v1/me/verification-email')
      .set(await as('auth0|ani', false))
      .expect(202);
    expect(res.body).toEqual({ queued: true });
    expect(jobs()).toHaveLength(1);
    expect(jobs()[0]!.body).toEqual({ user_id: 'auth0|ani', client_id: 'spa-client' });
  });

  it('an already confirmed email is 409 EMAIL_ALREADY_VERIFIED and makes no Auth0 call', async () => {
    fake.withUser('auth0|ani');
    const http = await start();
    const res = await http
      .post('/v1/me/verification-email')
      .set(await as('auth0|ani', true))
      .expect(409);
    expect(res.body.code).toBe('EMAIL_ALREADY_VERIFIED');
    expect(fake.calls).toEqual([]);
  });

  it('a social login is 409 VERIFICATION_NOT_APPLICABLE and makes no Auth0 call', async () => {
    fake.withUser('github|7');
    const http = await start();
    const res = await http
      .post('/v1/me/verification-email')
      .set(await as('github|7', false))
      .expect(409);
    expect(res.body.code).toBe('VERIFICATION_NOT_APPLICABLE');
    expect(fake.calls).toEqual([]);
  });

  it('is protected: 401 without a token, and no Auth0 call', async () => {
    const http = await start();
    await http.post('/v1/me/verification-email').expect(401);
    expect(fake.calls).toEqual([]);
  });

  it('is 503 INTEGRATION_UNAVAILABLE when the M2M application is not configured', async () => {
    const http = await start({}, false);
    const res = await http
      .post('/v1/me/verification-email')
      .set(await as('auth0|ani', false))
      .expect(503);
    expect(res.body.code).toBe('INTEGRATION_UNAVAILABLE');
    expect(fake.calls).toEqual([]);
  });

  it('Auth0 failing (here 403: the M2M app lacks update:users) is 503, with no secret in the response or the log', async () => {
    fake.withUser('auth0|ani');
    fake.verificationStatus = 403;
    const http = await start();
    const res = await http
      .post('/v1/me/verification-email')
      .set(await as('auth0|ani', false))
      .expect(503);
    expect(res.body.code).toBe('INTEGRATION_UNAVAILABLE');
    const everything = JSON.stringify(res.body) + logs.text();
    for (const secret of [fake.m2mToken, fake.clientSecret, 'secret.person@example.com']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('logs the request without the address or any token', async () => {
    fake.withUser('auth0|ani');
    const http = await start();
    await http
      .post('/v1/me/verification-email')
      .set(await as('auth0|ani', false))
      .expect(202);
    const text = logs.text();
    expect(text).toContain('verification email requested');
    for (const secret of [fake.m2mToken, fake.clientSecret, 'secret.person@example.com']) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('the budget: 1 a minute, 5 a day, per user', () => {
  it('a second request within the minute is 429 with Retry-After, and Auth0 hears of one', async () => {
    fake.withUser('auth0|ani');
    const http = await start();
    const alice = await as('auth0|ani', false);
    await http.post('/v1/me/verification-email').set(alice).expect(202);
    const res = await http.post('/v1/me/verification-email').set(alice).expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    const wait = Number(res.headers['retry-after']);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(60);
    expect(jobs()).toHaveLength(1);
  });

  it('is per user: another user is not held by the first one’s spend', async () => {
    fake.withUser('auth0|ani');
    fake.withUser('auth0|bo');
    const http = await start();
    await http
      .post('/v1/me/verification-email')
      .set(await as('auth0|ani', false))
      .expect(202);
    await http
      .post('/v1/me/verification-email')
      .set(await as('auth0|bo', false))
      .expect(202);
    expect(jobs()).toHaveLength(2);
  });

  it('the daily budget holds when the minute budget allows more', async () => {
    fake.withUser('auth0|ani');
    const http = await start({
      RATE_LIMIT_VERIFICATION_PER_MINUTE: '100',
      RATE_LIMIT_VERIFICATION_PER_DAY: '2',
    });
    const alice = await as('auth0|ani', false);
    await http.post('/v1/me/verification-email').set(alice).expect(202);
    await http.post('/v1/me/verification-email').set(alice).expect(202);
    const res = await http.post('/v1/me/verification-email').set(alice).expect(429);
    // The day's wait, not the minute's.
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(60);
    expect(jobs()).toHaveLength(2);
  });

  it('does not touch the budget of other routes', async () => {
    fake.withUser('auth0|ani');
    const http = await start();
    const alice = await as('auth0|ani', false);
    await http.post('/v1/me/verification-email').set(alice).expect(202);
    // An unconfirmed token is refused everywhere else (VER-API), so read /v1/me with a
    // confirmed token of the same user: the verification budget must not touch it.
    await http
      .get('/v1/me')
      .set(await as('auth0|ani', true))
      .expect(200);
  });
});

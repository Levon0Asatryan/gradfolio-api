import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TestTenant } from './jwks.js';

/**
 * A stand-in for Auth0's Management API and its token endpoint, served by the
 * test tenant under its issuer (as Auth0 serves them under the tenant domain),
 * over real HTTP: the client's queue, timeouts, headers and error mapping run
 * against a real transport, never a mocked fetch (docs/modules/m7/plan.md §10).
 *
 * Its shapes follow Auth0's documentation (`POST /oauth/token`, `GET
 * /api/v2/users/{id}`, `POST /api/v2/users/{id}/identities`); they are not
 * recordings of the real tenant (the spike, plan §2.1, has not run).
 */

export interface FakeIdentity {
  provider: string;
  user_id: string | number;
  connection: string;
  isSocial: boolean;
  access_token?: string;
}

export interface RecordedCall {
  method: string;
  path: string;
  authorization: string | undefined;
  body: unknown;
  at: number;
}

/** Holds the next link request until released. */
export interface Gate {
  /** Resolves when the held request has arrived. */
  arrived: Promise<void>;
  release(): void;
}

export interface FakeAuth0 {
  readonly clientId: string;
  readonly clientSecret: string;
  /** The M2M access token it issues: a sentinel no response or log may contain. */
  readonly m2mToken: string;
  /** sub -> identities. A sub absent here is a 404. */
  readonly users: Map<string, FakeIdentity[]>;
  readonly calls: RecordedCall[];
  /** The GitHub token Auth0 "holds" for a GitHub user id after a link or login. */
  githubTokenFor: (githubUserId: string) => string;
  tokenStatus: number;
  tokenExpiresIn: number;
  /** Answer GET identities with this status instead (and these headers). */
  identitiesStatus?: number;
  /** Answer the link with this status instead (and these headers); nothing is linked. */
  linkStatus?: number;
  /** The JSON body that status carries (Auth0's own error fields). */
  linkBody?: Record<string, unknown>;
  /** Answer an unlink with this status instead; nothing is unlinked. */
  unlinkStatus?: number;
  /** Answer a verification-email job with this status instead (and these headers). */
  verificationStatus?: number;
  /** Answer a user delete with this status instead; nothing is deleted. */
  deleteUserStatus?: number;
  /** Runs when an unlink arrives, before it is applied (a test reads GitHub's side here). */
  onUnlink?: (sub: string) => Promise<void>;
  /** Runs when a user delete arrives, before it is applied (a test reads the database here). */
  onDeleteUser?: (sub: string) => Promise<void>;
  failureHeaders: Record<string, string>;
  /** Adds a user (when new) with a GitHub identity holding `githubTokenFor(id)`. */
  withGithub(sub: string, githubUserId: string): void;
  /** Adds a user with only their primary identity. */
  withUser(sub: string): void;
  holdNextLink(): Gate;
  /** Calls to a path starting with this (`/api/v2/`, `/oauth/token`). */
  callsTo(prefix: string): RecordedCall[];
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(text ? JSON.parse(text) : undefined);
      } catch {
        resolve(text);
      }
    });
  });
}

function json(res: ServerResponse, status: number, body: unknown, headers = {}): void {
  if (res.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

/** The provider and id of a primary sub (`auth0|x` -> `auth0`, `x`). */
function primaryIdentity(sub: string): FakeIdentity {
  const [provider = 'auth0', ...rest] = sub.split('|');
  return {
    provider,
    user_id: rest.join('|'),
    connection: provider === 'auth0' ? 'Username-Password-Authentication' : provider,
    isSocial: provider !== 'auth0',
  };
}

function githubIdentity(id: string, token: string): FakeIdentity {
  return {
    provider: 'github',
    user_id: Number(id),
    connection: 'github',
    isSocial: true,
    access_token: token,
  };
}

export function installFakeAuth0(tenant: TestTenant): FakeAuth0 {
  let gate: { arrived: () => void; released: Promise<void> } | undefined;

  const fake: FakeAuth0 = {
    clientId: 'm2m-client-id',
    clientSecret: 'm2m-SENTINEL-client-secret',
    m2mToken: 'm2m-SENTINEL-access-token',
    users: new Map(),
    calls: [],
    githubTokenFor: (id) => `gho_SENTINEL_${id}`,
    tokenStatus: 200,
    tokenExpiresIn: 86_400,
    failureHeaders: {},
    withUser(sub) {
      if (!this.users.has(sub)) this.users.set(sub, [primaryIdentity(sub)]);
    },
    withGithub(sub, githubUserId) {
      this.withUser(sub);
      const list = this.users.get(sub)!;
      const token = this.githubTokenFor(githubUserId);
      const existing = list.findIndex((i) => i.provider === 'github');
      if (existing >= 0) list[existing] = githubIdentity(githubUserId, token);
      else list.push(githubIdentity(githubUserId, token));
    },
    holdNextLink() {
      let arrived!: () => void;
      let release!: () => void;
      const arrivedP = new Promise<void>((r) => (arrived = r));
      const released = new Promise<void>((r) => (release = r));
      gate = { arrived, released };
      return { arrived: arrivedP, release };
    },
    callsTo(prefix) {
      return this.calls.filter((c) => c.path.startsWith(prefix));
    },
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://fake');
    const body = await readBody(req);
    fake.calls.push({
      method: req.method ?? '',
      path: url.pathname,
      authorization: req.headers.authorization,
      body,
      at: Date.now(),
    });

    if (url.pathname === '/oauth/token' && req.method === 'POST') {
      const b = body as Record<string, unknown> | undefined;
      const valid =
        b?.grant_type === 'client_credentials' &&
        b.client_id === fake.clientId &&
        b.client_secret === fake.clientSecret &&
        b.audience === `${tenant.issuer}api/v2/`;
      if (!valid) return json(res, 401, { error: 'access_denied' });
      if (fake.tokenStatus !== 200) return json(res, fake.tokenStatus, { error: 'boom' });
      return json(res, 200, {
        access_token: fake.m2mToken,
        expires_in: fake.tokenExpiresIn,
        token_type: 'Bearer',
      });
    }

    if (req.headers.authorization !== `Bearer ${fake.m2mToken}`) {
      return json(res, 401, { statusCode: 401, error: 'Unauthorized' });
    }

    if (url.pathname === '/api/v2/jobs/verification-email' && req.method === 'POST') {
      if (fake.verificationStatus !== undefined) {
        return json(
          res,
          fake.verificationStatus,
          { statusCode: fake.verificationStatus },
          fake.failureHeaders,
        );
      }
      const userId = (body as { user_id?: unknown } | undefined)?.user_id;
      if (typeof userId !== 'string') return json(res, 400, { statusCode: 400 });
      if (!fake.users.has(userId)) return json(res, 404, { statusCode: 404, error: 'Not Found' });
      // Auth0's job answer: 201 with the job (its shape per the Management API docs).
      return json(res, 201, {
        status: 'pending',
        type: 'verification_email',
        created_at: new Date().toISOString(),
        id: 'job_fake',
      });
    }

    const identities = /^\/api\/v2\/users\/([^/]+)\/identities$/.exec(url.pathname);
    if (identities && req.method === 'POST') {
      if (gate) {
        const held = gate;
        gate = undefined;
        held.arrived();
        await held.released;
      }
      if (fake.linkStatus !== undefined) {
        return json(
          res,
          fake.linkStatus,
          fake.linkBody ?? { statusCode: fake.linkStatus },
          fake.failureHeaders,
        );
      }
      const primary = decodeURIComponent(identities[1]!);
      const sent = body as
        { link_with?: unknown; provider?: unknown; user_id?: unknown } | undefined;
      // As Auth0 does: a link_with token issued to another application (the frontend's) is
      // refused when the M2M application calls (production body, QA 2026-12-07).
      if (sent?.link_with !== undefined) {
        return json(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'JWT (link_with) contains an invalid aud claim.',
          errorCode: 'invalid_body',
        });
      }
      const secondary =
        typeof sent?.provider === 'string' && typeof sent.user_id === 'string'
          ? `${sent.provider}|${sent.user_id}`
          : undefined;
      if (!fake.users.has(primary) || secondary === undefined) return json(res, 400, {});
      const id = secondary.split('|')[1] ?? '';
      // Auth0 refuses to link a user to what it already is or holds (the message is the
      // fake's wording, not a recording; the production body is read from the log).
      const held = fake.users.get(primary)!;
      if (
        secondary === primary ||
        held.some((i) => i.provider === 'github' && String(i.user_id) === id)
      ) {
        return json(res, 400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'The user is already linked to the given account (fake)',
          errorCode: 'invalid_body',
        });
      }
      // A secondary identity that another user still holds is not a user of its own: Auth0
      // refuses (the wording is the fake's; M7-T37 relies on the refusal, not on the words).
      for (const [sub, list] of fake.users) {
        if (
          sub !== primary &&
          list.some((i) => i.provider === 'github' && String(i.user_id) === id)
        ) {
          if (sub !== `github|${id}`) {
            return json(res, 400, {
              statusCode: 400,
              error: 'Bad Request',
              message: 'The account is linked to another user (fake)',
              errorCode: 'invalid_body',
            });
          }
        }
      }
      fake.withGithub(primary, id);
      return json(res, 201, fake.users.get(primary));
    }

    const unlink = /^\/api\/v2\/users\/([^/]+)\/identities\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (unlink && req.method === 'DELETE') {
      await fake.onUnlink?.(decodeURIComponent(unlink[1]!));
      if (fake.unlinkStatus !== undefined) {
        return json(res, fake.unlinkStatus, { statusCode: fake.unlinkStatus }, fake.failureHeaders);
      }
      const primary = decodeURIComponent(unlink[1]!);
      const [provider, userId] = [decodeURIComponent(unlink[2]!), decodeURIComponent(unlink[3]!)];
      const list = fake.users.get(primary);
      const at =
        list?.findIndex((i) => i.provider === provider && String(i.user_id) === userId) ?? -1;
      if (list === undefined || at < 0)
        return json(res, 404, { statusCode: 404, error: 'Not Found' });
      const [removed] = list.splice(at, 1);
      // As Auth0 does: the former secondary is a standalone user again.
      fake.users.set(`${provider}|${userId}`, [removed!]);
      return json(res, 200, list);
    }

    const user = /^\/api\/v2\/users\/([^/]+)$/.exec(url.pathname);
    if (user && req.method === 'DELETE') {
      const sub = decodeURIComponent(user[1]!);
      await fake.onDeleteUser?.(sub);
      if (fake.deleteUserStatus !== undefined) {
        return json(res, fake.deleteUserStatus, { statusCode: fake.deleteUserStatus });
      }
      // The user and every identity linked to it go.
      if (!fake.users.delete(sub)) return json(res, 404, { statusCode: 404, error: 'Not Found' });
      return res.writeHead(204).end();
    }
    if (user && req.method === 'GET') {
      if (fake.identitiesStatus !== undefined) {
        return json(
          res,
          fake.identitiesStatus,
          { statusCode: fake.identitiesStatus },
          fake.failureHeaders,
        );
      }
      const list = fake.users.get(decodeURIComponent(user[1]!));
      if (!list) return json(res, 404, { statusCode: 404, error: 'Not Found' });
      return json(res, 200, { identities: list });
    }

    return json(res, 404, {});
  };

  tenant.addRoute((req, res) => {
    const path = (req.url ?? '').split('?')[0] ?? '';
    if (path !== '/oauth/token' && !path.startsWith('/api/v2/')) return false;
    void handle(req, res);
    return true;
  });
  return fake;
}

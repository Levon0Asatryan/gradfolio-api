import { describe, expect, it } from 'vitest';
import {
  githubIntegrationSettings,
  loadConfig,
  loadDatabaseConfig,
  parseByteSize,
} from './index.js';

const DATABASE_URL = 'mysql://gradfolio:gradfolio@localhost:3306/gradfolio';
const AUTH = {
  AUTH0_ISSUER_BASE_URL: 'https://tenant.eu.auth0.com/',
  AUTH0_AUDIENCE: 'https://api.gradfolio.app',
};
const REQUIRED = { DATABASE_URL, ...AUTH };

describe('loadConfig', () => {
  it('applies defaults when only the required keys are set', () => {
    const cfg = loadConfig(REQUIRED);

    expect(cfg).toMatchObject({
      NODE_ENV: 'development',
      LOG_LEVEL: 'info',
      API_PORT: 3000,
      API_BODY_LIMIT: '256kb',
      API_DOCS_ENABLED: false,
      TRUST_PROXY: false,
      DATABASE_POOL_MAX: 10,
      DATABASE_SSL: 'off',
      MIGRATION_LOCK_TIMEOUT_S: 60,
      AUTH0_JWKS_TIMEOUT_MS: 3000,
      AUTH0_CLOCK_TOLERANCE_S: 5,
      RATE_LIMIT_WINDOW_S: 60,
      RATE_LIMIT_DEFAULT: 120,
      RATE_LIMIT_SEARCH: 30,
      RATE_LIMIT_IMPORT: 5,
      RATE_LIMIT_AI: 10,
      RATE_LIMIT_UPLOAD: 20,
      RATE_LIMIT_LINKEDIN: 3,
      RATE_LIMIT_VERIFICATION_PER_MINUTE: 1,
      RATE_LIMIT_VERIFICATION_PER_DAY: 5,
      UPLOAD_MAX_IMAGE_BYTES: 5_000_000,
      UPLOAD_MAX_PDF_BYTES: 20_000_000,
      UPLOAD_URL_TTL_S: 300,
      FILE_READ_URL_TTL_S: 300,
      UPLOAD_MAX_FILES_PER_USER: 200,
      PROJECT_MAX_ATTACHMENTS: 20,
      IMPORT_MAX_ZIP_BYTES: 100_000_000,
      IMPORT_MAX_PENDING: 3,
      IMPORT_MAX_ENTRIES: 5000,
      IMPORT_MAX_UNCOMPRESSED_BYTES: 500_000_000,
      IMPORT_MAX_ENTRY_BYTES: 10_000_000,
      IMPORT_MAX_RATIO: 100,
      IMPORT_MAX_ROWS: 2000,
      IMPORT_MAX_CONCURRENT: 2,
      PROFILE_PROJECTS_LIMIT: 50,
      PROFILE_MAX_SECTION_ITEMS: 50,
      PROFILE_MAX_SKILLS: 100,
      PROJECT_MAX_PER_USER: 100,
      PROJECT_MAX_TAGS: 20,
      PROJECT_MAX_TECHNOLOGIES: 30,
      PROJECT_MAX_LINKS: 10,
      PROJECT_DESCRIPTION_MAX_BYTES: 100_000,
      PROJECT_MAX_TEAM: 20,
      RATE_LIMIT_LOOKUP: 30,
      RATE_LIMIT_BROWSE: 60,
      RATE_LIMIT_DEFAULT_SHARED: 600,
      RATE_LIMIT_SEARCH_SHARED: 300,
      RATE_LIMIT_BROWSE_SHARED: 600,
      DISCOVERY_PAGE_SIZE: 12,
      DISCOVERY_PAGE_MAX: 30,
      SEARCH_GROUP_SIZE: 6,
      DISCOVERY_CACHE_S: 60,
      DASHBOARD_ACTIVITY_DAYS: 30,
      DASHBOARD_RECENT_PROJECTS: 3,
      DASHBOARD_FEED_SIZE: 5,
      SUGGEST_SIZE: 5,
      RATE_LIMIT_SUGGEST: 240,
      RATE_LIMIT_SUGGEST_SHARED: 2400,
      TAG_CLOUD_MAX: 100,
      TAG_CLOUD_SIZE: 40,
      FACET_MAX: 50,
      TEAMS_PAGE_MAX: 50,
      TEAMS_PAGE_SIZE: 20,
      ACTIVITIES_PAGE_MAX: 50,
      ACTIVITIES_PAGE_SIZE: 20,
      NOTIFICATIONS_PAGE_MAX: 50,
      NOTIFICATIONS_PAGE_SIZE: 20,
      PROJECTS_PAGE_SIZE: 20,
      PROJECTS_PAGE_MAX: 50,
      ATTACHMENT_VIDEO_HOSTS: [
        'youtube.com',
        'www.youtube.com',
        'm.youtube.com',
        'youtu.be',
        'vimeo.com',
        'player.vimeo.com',
      ],
    });
  });

  it('refuses to boot without DATABASE_URL', () => {
    expect(() => loadConfig(AUTH)).toThrow(/DATABASE_URL/);
  });

  it.each(['AUTH0_ISSUER_BASE_URL', 'AUTH0_AUDIENCE'])('refuses to boot without %s', (key) => {
    const env: NodeJS.ProcessEnv = { ...REQUIRED };
    delete env[key];
    expect(() => loadConfig(env)).toThrow(new RegExp(key));
  });

  it('refuses an empty audience', () => {
    expect(() => loadConfig({ ...REQUIRED, AUTH0_AUDIENCE: '  ' })).toThrow(/AUTH0_AUDIENCE/);
  });

  it.each([
    ['https://tenant.eu.auth0.com/', 'https://tenant.eu.auth0.com/'],
    ['https://tenant.eu.auth0.com', 'https://tenant.eu.auth0.com/'],
    ['https://TENANT.eu.auth0.com', 'https://tenant.eu.auth0.com/'],
    ['http://127.0.0.1:4010/', 'http://127.0.0.1:4010/'],
  ])('normalizes the issuer %j to %j (one trailing slash)', (input, issuer) => {
    expect(loadConfig({ ...REQUIRED, AUTH0_ISSUER_BASE_URL: input }).AUTH0_ISSUER_BASE_URL).toBe(
      issuer,
    );
  });

  it.each([
    'tenant.eu.auth0.com',
    'https://tenant.eu.auth0.com/api/v2/',
    'https://tenant.eu.auth0.com/?x=1',
    'https://tenant.eu.auth0.com/#x',
    'https://user:pass@tenant.eu.auth0.com/',
    'ftp://tenant.eu.auth0.com/',
  ])('refuses the issuer %j', (value) => {
    expect(() => loadConfig({ ...REQUIRED, AUTH0_ISSUER_BASE_URL: value })).toThrow(
      /AUTH0_ISSUER_BASE_URL/,
    );
  });

  it('requires an https issuer in production', () => {
    const prod = { ...REQUIRED, NODE_ENV: 'production', DATABASE_SSL: 'required' };
    expect(() => loadConfig({ ...prod, AUTH0_ISSUER_BASE_URL: 'http://tenant.test/' })).toThrow(
      /AUTH0_ISSUER_BASE_URL: must be https in production/,
    );
    expect(loadConfig(prod).AUTH0_ISSUER_BASE_URL).toBe('https://tenant.eu.auth0.com/');
  });

  it.each([
    ['AUTH0_JWKS_TIMEOUT_MS', '99'],
    ['AUTH0_JWKS_TIMEOUT_MS', '30001'],
    ['AUTH0_CLOCK_TOLERANCE_S', '-1'],
    ['AUTH0_CLOCK_TOLERANCE_S', '61'],
    ['RATE_LIMIT_WINDOW_S', '0'],
    ['RATE_LIMIT_DEFAULT', '0'],
    ['RATE_LIMIT_SEARCH', 'many'],
    ['RATE_LIMIT_IMPORT', '1.5'],
    ['RATE_LIMIT_AI', '-3'],
    ['RATE_LIMIT_VERIFICATION_PER_MINUTE', '0'],
    ['RATE_LIMIT_VERIFICATION_PER_MINUTE', '1.5'],
    ['RATE_LIMIT_VERIFICATION_PER_MINUTE', '101'],
    ['RATE_LIMIT_VERIFICATION_PER_DAY', '0'],
    ['RATE_LIMIT_VERIFICATION_PER_DAY', '1.5'],
    ['RATE_LIMIT_VERIFICATION_PER_DAY', '1001'],
    ['PROFILE_MAX_SECTION_ITEMS', '0'],
    ['PROFILE_MAX_SKILLS', '1001'],
    ['PROFILE_PROJECTS_LIMIT', '0'],
    ['PROFILE_PROJECTS_LIMIT', '501'],
    ['PROJECT_MAX_PER_USER', '0'],
    ['PROJECT_MAX_TAGS', '101'],
    ['PROJECT_DESCRIPTION_MAX_BYTES', '10'],
    ['STORAGE_BUCKET', 'Not A Bucket'],
    ['STORAGE_BUCKET', 'a'],
    ['UPLOAD_URL_TTL_S', '10'],
    ['FILE_READ_URL_TTL_S', '7200'],
    ['UPLOAD_MAX_IMAGE_BYTES', '10'],
    ['PROJECT_MAX_TEAM', '0'],
    ['RATE_LIMIT_LOOKUP', '0'],
    ['TEAMS_PAGE_SIZE', '0'],
    ['TEAMS_PAGE_MAX', '101'],
    ['ACTIVITIES_PAGE_SIZE', '0'],
    ['ACTIVITIES_PAGE_MAX', '201'],
    ['NOTIFICATIONS_PAGE_SIZE', '0'],
    ['NOTIFICATIONS_PAGE_MAX', '201'],
    ['PROJECTS_PAGE_SIZE', '0'],
    ['PROJECTS_PAGE_MAX', '201'],
    ['DISCOVERY_PAGE_SIZE', '0'],
    ['DASHBOARD_ACTIVITY_DAYS', '0'],
    ['DASHBOARD_RECENT_PROJECTS', '21'],
    ['DASHBOARD_FEED_SIZE', '51'],
    ['SUGGEST_SIZE', '11'],
    ['SUGGEST_SIZE', '0'],
    ['RATE_LIMIT_SUGGEST', '0'],
    ['DISCOVERY_CACHE_S', '-1'],
    ['DISCOVERY_CACHE_S', '3601'],
    ['TAG_CLOUD_MAX', '201'],
    ['TAG_CLOUD_SIZE', '0'],
    ['FACET_MAX', '0'],
    ['DISCOVERY_PAGE_MAX', '101'],
    ['SEARCH_GROUP_SIZE', '31'],
    ['RATE_LIMIT_BROWSE', '0'],
    ['RATE_LIMIT_SEARCH_SHARED', '0'],
    ['PROXY_SHARED_SECRETS', 'too-short'],
    ['PROXY_SHARED_SECRETS', `${'a'.repeat(40)},${'b'.repeat(40)},${'c'.repeat(40)}`],
  ])('refuses %s=%j', (key, value) => {
    expect(() => loadConfig({ ...REQUIRED, [key]: value })).toThrow(new RegExp(key));
  });

  it('accepts the verification budgets at their bounds', () => {
    expect(
      loadConfig({
        ...REQUIRED,
        RATE_LIMIT_VERIFICATION_PER_MINUTE: '100',
        RATE_LIMIT_VERIFICATION_PER_DAY: '1000',
      }),
    ).toMatchObject({
      RATE_LIMIT_VERIFICATION_PER_MINUTE: 100,
      RATE_LIMIT_VERIFICATION_PER_DAY: 1000,
    });
    expect(loadConfig({ ...REQUIRED, RATE_LIMIT_VERIFICATION_PER_DAY: '1' })).toMatchObject({
      RATE_LIMIT_VERIFICATION_PER_DAY: 1,
    });
  });

  it('refuses a default page size above the maximum, and accepts one equal to it', () => {
    expect(() => loadConfig({ ...REQUIRED, PROJECTS_PAGE_MAX: '5' })).toThrow(/PROJECTS_PAGE_SIZE/);
    expect(
      loadConfig({ ...REQUIRED, PROJECTS_PAGE_MAX: '5', PROJECTS_PAGE_SIZE: '5' })
        .PROJECTS_PAGE_SIZE,
    ).toBe(5);
  });

  it('refuses a discovery page size or group size above the maximum, and accepts one equal to it', () => {
    expect(() => loadConfig({ ...REQUIRED, DISCOVERY_PAGE_MAX: '5' })).toThrow(
      /DISCOVERY_PAGE_SIZE/,
    );
    expect(() => loadConfig({ ...REQUIRED, DISCOVERY_PAGE_MAX: '5' })).toThrow(/SEARCH_GROUP_SIZE/);
    const ok = loadConfig({
      ...REQUIRED,
      DISCOVERY_PAGE_MAX: '5',
      DISCOVERY_PAGE_SIZE: '5',
      SEARCH_GROUP_SIZE: '5',
    });
    expect(ok.DISCOVERY_PAGE_SIZE).toBe(5);
  });

  it('refuses a default tag cloud size above its maximum', () => {
    expect(() => loadConfig({ ...REQUIRED, TAG_CLOUD_MAX: '10' })).toThrow(/TAG_CLOUD_SIZE/);
    expect(
      loadConfig({ ...REQUIRED, TAG_CLOUD_MAX: '10', TAG_CLOUD_SIZE: '10' }).TAG_CLOUD_SIZE,
    ).toBe(10);
  });

  it('reads PROXY_SHARED_SECRETS as a list of at most two secrets, none by default', () => {
    expect(loadConfig(REQUIRED).PROXY_SHARED_SECRETS).toEqual([]);
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    expect(
      loadConfig({ ...REQUIRED, PROXY_SHARED_SECRETS: ` ${a} , ${b} ` }).PROXY_SHARED_SECRETS,
    ).toEqual([a, b]);
  });

  it('refuses a default notification page size above the maximum, and accepts one equal to it', () => {
    expect(() => loadConfig({ ...REQUIRED, NOTIFICATIONS_PAGE_MAX: '5' })).toThrow(
      /NOTIFICATIONS_PAGE_SIZE/,
    );
    expect(
      loadConfig({ ...REQUIRED, NOTIFICATIONS_PAGE_MAX: '5', NOTIFICATIONS_PAGE_SIZE: '5' })
        .NOTIFICATIONS_PAGE_SIZE,
    ).toBe(5);
  });

  it('refuses a default activity page size above the maximum, and accepts one equal to it', () => {
    expect(() => loadConfig({ ...REQUIRED, ACTIVITIES_PAGE_MAX: '5' })).toThrow(
      /ACTIVITIES_PAGE_SIZE/,
    );
    expect(
      loadConfig({ ...REQUIRED, ACTIVITIES_PAGE_MAX: '5', ACTIVITIES_PAGE_SIZE: '5' })
        .ACTIVITIES_PAGE_SIZE,
    ).toBe(5);
  });

  it('refuses a default teams page size above the maximum, and accepts one equal to it', () => {
    expect(() => loadConfig({ ...REQUIRED, TEAMS_PAGE_MAX: '5' })).toThrow(/TEAMS_PAGE_SIZE/);
    expect(
      loadConfig({ ...REQUIRED, TEAMS_PAGE_MAX: '5', TEAMS_PAGE_SIZE: '5' }).TEAMS_PAGE_SIZE,
    ).toBe(5);
  });

  it('refuses a non-mysql database URL', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://u:p@h/db' })).toThrow(/mysql:\/\//);
  });

  it('names every offending key, not only the first', () => {
    expect(() => loadConfig({ ...REQUIRED, API_PORT: '0', LOG_LEVEL: 'loud' })).toThrow(
      /API_PORT[\s\S]*LOG_LEVEL|LOG_LEVEL[\s\S]*API_PORT/,
    );
  });

  it.each(['yes', '1', 'TRUE', ''])('refuses %j as a boolean switch', (value) => {
    expect(() => loadConfig({ ...REQUIRED, API_DOCS_ENABLED: value })).toThrow(/API_DOCS_ENABLED/);
  });

  it('parses boolean switches', () => {
    expect(loadConfig({ ...REQUIRED, API_DOCS_ENABLED: 'true' }).API_DOCS_ENABLED).toBe(true);
  });

  it.each([
    ['false', false],
    ['1', 1],
    ['10', 10],
  ])('reads TRUST_PROXY=%j as %j', (value, expected) => {
    expect(loadConfig({ ...REQUIRED, TRUST_PROXY: value }).TRUST_PROXY).toBe(expected);
  });

  it('refuses TRUST_PROXY=true, which would believe a client-written header', () => {
    expect(() => loadConfig({ ...REQUIRED, TRUST_PROXY: 'true' })).not.toThrow(/from 1 to 10/);
    expect(() => loadConfig({ ...REQUIRED, TRUST_PROXY: 'true' })).toThrow(
      /TRUST_PROXY: .*"true" trusts a client-written header/,
    );
  });

  it.each(['0', '11', '1.5', 'yes', ''])('refuses TRUST_PROXY=%j', (value) => {
    expect(() => loadConfig({ ...REQUIRED, TRUST_PROXY: value })).toThrow(/TRUST_PROXY/);
  });

  it.each(['64kbb', 'abc', '0kb', '64', '9mb'])('refuses body limit %j', (value) => {
    expect(() => loadConfig({ ...REQUIRED, API_BODY_LIMIT: value })).toThrow(/API_BODY_LIMIT/);
  });

  it.each(['-1', '3601', '1.5', 'soon'])('refuses migration lock timeout %j', (value) => {
    expect(() => loadConfig({ ...REQUIRED, MIGRATION_LOCK_TIMEOUT_S: value })).toThrow(
      /MIGRATION_LOCK_TIMEOUT_S/,
    );
  });

  it('names the root when the environment is not an object at all', () => {
    expect(() => loadConfig('not-an-env' as unknown as NodeJS.ProcessEnv)).toThrow(/\(root\)/);
  });

  it('requires TLS to the database in production', () => {
    expect(() => loadConfig({ ...REQUIRED, NODE_ENV: 'production' })).toThrow(/DATABASE_SSL/);
    expect(
      loadConfig({ ...REQUIRED, NODE_ENV: 'production', DATABASE_SSL: 'required' }).DATABASE_SSL,
    ).toBe('required');
  });

  describe('DATABASE_SOCKET_PATH', () => {
    const SOCKET = '/cloudsql/project:us-east1:gradfolio-db';
    const prod = { ...REQUIRED, NODE_ENV: 'production' };

    it('is unset by default', () => {
      expect(loadConfig(REQUIRED).DATABASE_SOCKET_PATH).toBeUndefined();
    });

    it('replaces TLS in production: the socket alone is accepted', () => {
      const cfg = loadConfig({ ...prod, DATABASE_SOCKET_PATH: SOCKET });
      expect(cfg).toMatchObject({ DATABASE_SOCKET_PATH: SOCKET, DATABASE_SSL: 'off' });
    });

    it('still refuses production over the network without TLS', () => {
      expect(() => loadConfig(prod)).toThrow(/DATABASE_SSL/);
    });

    it('refuses TLS together with a socket, in any environment', () => {
      for (const NODE_ENV of ['production', 'development']) {
        expect(() =>
          loadConfig({
            ...REQUIRED,
            NODE_ENV,
            DATABASE_SOCKET_PATH: SOCKET,
            DATABASE_SSL: 'required',
          }),
        ).toThrow(/DATABASE_SSL: TLS does not apply to a Unix socket/);
      }
    });

    it.each([
      ['relative', 'cloudsql/x'],
      ['whitespace', '/cloudsql/a b'],
      ['too long', `/${'a'.repeat(107)}`],
      ['too long in bytes, short in characters', `/${'é'.repeat(54)}`],
      ['empty', ''],
    ])('refuses a %s path', (_why, value) => {
      expect(() => loadConfig({ ...REQUIRED, DATABASE_SOCKET_PATH: value })).toThrow(
        /DATABASE_SOCKET_PATH/,
      );
    });
  });
});

describe('GitHub connect settings (docs/modules/m7/plan.md §8)', () => {
  const GITHUB = {
    AUTH0_CLIENT_ID: 'spa-client',
    AUTH0_M2M_CLIENT_ID: 'm2m-client',
    AUTH0_M2M_CLIENT_SECRET: 'm2m-secret',
    GITHUB_CLIENT_ID: 'gh-client',
    GITHUB_CLIENT_SECRET: 'gh-secret',
  };

  it('are all optional, with defaults; unset, the integration is off', () => {
    const cfg = loadConfig(REQUIRED);
    expect(cfg).toMatchObject({
      GITHUB_API_BASE_URL: 'https://api.github.com/',
      GITHUB_TIMEOUT_MS: 10_000,
      GITHUB_TOKEN_CACHE_S: 300,
      GITHUB_TOKEN_CACHE_MAX: 1000,
      AUTH0_MANAGEMENT_TIMEOUT_MS: 5000,
      AUTH0_MANAGEMENT_SPACING_MS: 500,
      INTEGRATION_NONCE_TTL_S: 600,
      LINK_ID_TOKEN_MAX_AGE_S: 300,
      RATE_LIMIT_INTEGRATION: 30,
    });
    expect(githubIntegrationSettings(cfg)).toBeUndefined();
  });

  it('are on only when all five credentials are set', () => {
    expect(githubIntegrationSettings(loadConfig({ ...REQUIRED, ...GITHUB }))).toEqual({
      auth0ClientId: 'spa-client',
      m2mClientId: 'm2m-client',
      m2mClientSecret: 'm2m-secret',
      githubClientId: 'gh-client',
      githubClientSecret: 'gh-secret',
    });
    for (const key of ['AUTH0_CLIENT_ID', 'AUTH0_M2M_CLIENT_ID', 'GITHUB_CLIENT_ID'] as const) {
      const partial: Record<string, string | undefined> = { ...REQUIRED, ...GITHUB };
      delete partial[key];
      if (key === 'AUTH0_M2M_CLIENT_ID') delete partial.AUTH0_M2M_CLIENT_SECRET;
      if (key === 'GITHUB_CLIENT_ID') delete partial.GITHUB_CLIENT_SECRET;
      expect(githubIntegrationSettings(loadConfig(partial)), key).toBeUndefined();
    }
  });

  it('read a blank value as unset', () => {
    const cfg = loadConfig({ ...REQUIRED, ...GITHUB, AUTH0_CLIENT_ID: '  ' });
    expect(cfg.AUTH0_CLIENT_ID).toBeUndefined();
    expect(githubIntegrationSettings(cfg)).toBeUndefined();
  });

  it.each([
    ['AUTH0_M2M_CLIENT_ID', 'AUTH0_M2M_CLIENT_SECRET'],
    ['AUTH0_M2M_CLIENT_SECRET', 'AUTH0_M2M_CLIENT_SECRET'],
    ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    ['GITHUB_CLIENT_SECRET', 'GITHUB_CLIENT_SECRET'],
  ])('refuse %s without its pair', (alone, reported) => {
    expect(() => loadConfig({ ...REQUIRED, [alone]: 'x' })).toThrow(
      new RegExp(`${reported}: .*must be set together`),
    );
  });

  it('normalize the GitHub API base to end in a slash, and refuse anything but an http(s) URL', () => {
    expect(
      loadConfig({ ...REQUIRED, GITHUB_API_BASE_URL: 'http://127.0.0.1:9999' }).GITHUB_API_BASE_URL,
    ).toBe('http://127.0.0.1:9999/');
    expect(
      loadConfig({ ...REQUIRED, GITHUB_API_BASE_URL: 'https://ghe.example/api/v3' })
        .GITHUB_API_BASE_URL,
    ).toBe('https://ghe.example/api/v3/');
    for (const bad of ['ftp://x.example/', 'https://u:p@x.example/', 'https://x.example/?a=1']) {
      expect(() => loadConfig({ ...REQUIRED, GITHUB_API_BASE_URL: bad }), bad).toThrow(
        /GITHUB_API_BASE_URL/,
      );
    }
  });

  it('require https for the GitHub API in production', () => {
    const production = {
      ...REQUIRED,
      NODE_ENV: 'production',
      DATABASE_SSL: 'required',
    };
    expect(() => loadConfig({ ...production, GITHUB_API_BASE_URL: 'http://x.example/' })).toThrow(
      /GITHUB_API_BASE_URL: must be https in production/,
    );
    expect(loadConfig(production).GITHUB_API_BASE_URL).toBe('https://api.github.com/');
  });

  it('bound the token cache to 15 minutes', () => {
    expect(() => loadConfig({ ...REQUIRED, GITHUB_TOKEN_CACHE_S: '901' })).toThrow(
      /GITHUB_TOKEN_CACHE_S/,
    );
    expect(loadConfig({ ...REQUIRED, GITHUB_TOKEN_CACHE_S: '0' }).GITHUB_TOKEN_CACHE_S).toBe(0);
  });
});

describe('AUTH0_DELETE_USERS (docs/modules/m7/plan.md §2.8)', () => {
  const FIVE = {
    AUTH0_CLIENT_ID: 'spa',
    AUTH0_M2M_CLIENT_ID: 'm2m',
    AUTH0_M2M_CLIENT_SECRET: 'secret',
    GITHUB_CLIENT_ID: 'gh',
    GITHUB_CLIENT_SECRET: 'ghs',
  };
  it('is off by default, and on only with the credentials that can delete', () => {
    expect(loadConfig(REQUIRED).AUTH0_DELETE_USERS).toBe(false);
    expect(
      loadConfig({ ...REQUIRED, ...FIVE, AUTH0_DELETE_USERS: 'true' }).AUTH0_DELETE_USERS,
    ).toBe(true);
    expect(() => loadConfig({ ...REQUIRED, AUTH0_DELETE_USERS: 'true' })).toThrow(
      /AUTH0_DELETE_USERS/,
    );
  });
});

describe('ACCOUNT_TOMBSTONE_TTL_S (docs/modules/m7/plan.md §2.8)', () => {
  it('defaults to two hours, covering the one-hour access token with a margin', () => {
    expect(loadConfig(REQUIRED).ACCOUNT_TOMBSTONE_TTL_S).toBe(7200);
  });
  it('is bounded: at least a minute, at most two days', () => {
    expect(() => loadConfig({ ...REQUIRED, ACCOUNT_TOMBSTONE_TTL_S: '59' })).toThrow(
      /ACCOUNT_TOMBSTONE_TTL_S/,
    );
    expect(() => loadConfig({ ...REQUIRED, ACCOUNT_TOMBSTONE_TTL_S: '172801' })).toThrow(
      /ACCOUNT_TOMBSTONE_TTL_S/,
    );
  });
});

describe('suggestion settings (docs/modules/m7/plan.md §6)', () => {
  it('default sensibly, and the university domains default to none', () => {
    expect(loadConfig(REQUIRED)).toMatchObject({
      SUGGESTIONS_MIN_INTERVAL_S: 900,
      SUGGESTIONS_MAX_OPEN: 50,
      SUGGESTIONS_LANGUAGE_REPOS: 5,
      SUGGESTIONS_PAGE_SIZE: 20,
      SUGGESTIONS_PAGE_MAX: 100,
      LINKEDIN_REIMPORT_DAYS: 90,
      UNIVERSITY_DOMAINS: [],
      UNIVERSITY_ORGS: {},
    });
  });

  it('parses UNIVERSITY_DOMAINS as a lower-cased list, and needs a name with it', () => {
    const cfg = loadConfig({
      ...REQUIRED,
      UNIVERSITY_DOMAINS: ' Polytechnic.AM , ,cs.example.edu',
      UNIVERSITY_NAME: 'National Polytechnic University of Armenia',
    });
    expect(cfg.UNIVERSITY_DOMAINS).toEqual(['polytechnic.am', 'cs.example.edu']);
    expect(cfg.UNIVERSITY_NAME).toBe('National Polytechnic University of Armenia');
    expect(() => loadConfig({ ...REQUIRED, UNIVERSITY_DOMAINS: 'polytechnic.am' })).toThrow(
      /UNIVERSITY_NAME/,
    );
  });

  it.each(['@polytechnic.am', 'polytechnic', 'poly technic.am', 'a.am/evil', '*.polytechnic.am'])(
    'refuses UNIVERSITY_DOMAINS entry %s',
    (bad) => {
      expect(() =>
        loadConfig({ ...REQUIRED, UNIVERSITY_DOMAINS: bad, UNIVERSITY_NAME: 'X' }),
      ).toThrow(/UNIVERSITY_DOMAINS/);
    },
  );

  it('parses UNIVERSITY_ORGS as login or login=Name, lower-cased logins', () => {
    const cfg = loadConfig({
      ...REQUIRED,
      UNIVERSITY_ORGS: ' Poly-Club = Polytechnic Club = Main , plain, ,=x',
    });
    expect(cfg.UNIVERSITY_ORGS).toEqual({
      'poly-club': 'Polytechnic Club = Main',
      plain: 'plain',
    });
    expect(() => loadConfig({ ...REQUIRED, UNIVERSITY_ORGS: 'not a login' })).toThrow(
      /UNIVERSITY_ORGS/,
    );
  });

  it('refuses a default page size above the maximum', () => {
    expect(() =>
      loadConfig({ ...REQUIRED, SUGGESTIONS_PAGE_SIZE: '60', SUGGESTIONS_PAGE_MAX: '50' }),
    ).toThrow(/SUGGESTIONS_PAGE_MAX/);
  });
});

describe('loadDatabaseConfig', () => {
  it('needs only the database settings: the migrate service has no Auth0 settings', () => {
    const cfg = loadDatabaseConfig({ DATABASE_URL });
    expect(cfg.DATABASE_URL).toBe(DATABASE_URL);
    expect(cfg).not.toHaveProperty('AUTH0_AUDIENCE');
  });

  it('still requires TLS to the database in production', () => {
    expect(() => loadDatabaseConfig({ DATABASE_URL, NODE_ENV: 'production' })).toThrow(
      /DATABASE_SSL/,
    );
  });

  it('accepts a socket in production without TLS, and refuses both together', () => {
    const SOCKET = '/cloudsql/p:r:i';
    const env = { DATABASE_URL, NODE_ENV: 'production', DATABASE_SOCKET_PATH: SOCKET };
    expect(loadDatabaseConfig(env).DATABASE_SOCKET_PATH).toBe(SOCKET);
    expect(() => loadDatabaseConfig({ ...env, DATABASE_SSL: 'required' })).toThrow(
      /TLS does not apply/,
    );
  });
});

describe('parseByteSize', () => {
  it.each([
    ['1kb', 1024],
    ['256kb', 262_144],
    ['8mb', 8 * 1024 * 1024],
  ])('%s is %d bytes', (input, bytes) => {
    expect(parseByteSize(input)).toBe(bytes);
  });

  it.each(['', 'kb', '1.5mb', '1gb', '-1kb', '01kb'])('rejects %j', (input) => {
    expect(parseByteSize(input)).toBeUndefined();
  });
});

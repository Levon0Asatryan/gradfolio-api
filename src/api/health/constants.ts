/**
 * The health endpoint paths, defined once.
 *
 * They appear in the controller's route decorators and in the global-prefix
 * exclusions; renaming one without the other would silently move a health
 * endpoint under `/v1`, where a platform's probe would not find it.
 */
/**
 * Cloud Run's front end reserves paths ending in `z` on `*.run.app` and answers
 * its own 404 before the app sees them, so `/healthz` is unreachable from
 * outside. `/health/live` is the liveness path to use there; `/healthz` stays
 * for internal probes (compose, CI) and existing callers.
 */
export const LIVENESS_PATH = 'health/live';
export const LIVENESS_LEGACY_PATH = 'healthz';
export const READINESS_PATH = 'readyz';

export const HEALTH_PATHS = [LIVENESS_PATH, LIVENESS_LEGACY_PATH, READINESS_PATH];

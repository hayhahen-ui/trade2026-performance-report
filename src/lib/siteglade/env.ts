// LOCKED — Siteglade managed backend PUBLIC env reader. Do not edit.
//
// Reads the site's PUBLIC config from ./env.config, which Siteglade SERVER-
// GENERATES with baked string literals at build/preview/deploy. This file holds
// NO framework-specific env access (no process.env, no import.meta) on purpose:
// that is what makes the locked client/auth work identically on Next.js, Vite,
// server-side rendering, and the in-process preview renderer (which transpiles to
// CommonJS, where `import.meta` would be a syntax error). Only PUBLIC, client-safe
// values are ever exposed here.
//
// Import-safe: nothing runs at module load; each getter just reads a baked string.

import { SITEGLADE_ENV } from './env.config';

/** Empty baked values mean "not configured" → return undefined so callers degrade. */
function value(raw: string): string | undefined {
	return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

/** The public Supabase URL for this site's managed backend. */
export function supabaseUrl(): string | undefined {
	return value(SITEGLADE_ENV.supabaseUrl);
}

/** The public Supabase anon key (RLS-protected; safe in the browser). */
export function supabaseAnonKey(): string | undefined {
	return value(SITEGLADE_ENV.supabaseAnonKey);
}

/** The Siteglade auth-gateway base URL (e.g. https://host/api/site-auth). */
export function sitegladeAuthUrl(): string | undefined {
	return value(SITEGLADE_ENV.authUrl);
}

/** The unguessable per-site key the gateway resolves this tenant by. */
export function sitegladeSiteKey(): string | undefined {
	return value(SITEGLADE_ENV.siteKey);
}

/**
 * The public Cloudflare Turnstile site key, when the platform enforces a CAPTCHA
 * after repeated failed sign-ins. Absent unless the operator configured Turnstile;
 * the auth UI only renders the widget when this is present.
 */
export function turnstileSiteKey(): string | undefined {
	return value(SITEGLADE_ENV.turnstileSiteKey);
}

/**
 * The BackendCore base origin (the platform host serving /api/v1/*). Empty/undefined
 * means same-origin → callers use relative /api/v1 paths. The server-side stamp ALWAYS
 * bakes an absolute backendUrl for a BackendCore site (and the verify gate blocks a
 * build where it is missing), so the client never has to guess the host.
 */
export function backendCoreUrl(): string | undefined {
	return value((SITEGLADE_ENV as { backendUrl?: string }).backendUrl ?? '');
}

/** This app's baked, unguessable BackendCore resolver key (X-Siteglade-App). */
export function sitegladeAppKey(): string | undefined {
	return value((SITEGLADE_ENV as { appKey?: string }).appKey ?? '');
}

/**
 * True when the site is wired to BackendCore (the per-app isolated backend). Requires
 * the baked app key; the base URL may be empty (same-origin). When false, the locked
 * client falls back to the legacy shared-Supabase path.
 */
export function isBackendCoreMode(): boolean {
	return Boolean(sitegladeAppKey());
}

/**
 * Siteglade Multiplayer's address (wss://mp.siteglade.page), baked only into a
 * game that uses multiplayer.ts. Undefined everywhere else.
 */
export function multiplayerUrl(): string | undefined {
	return value(
		(SITEGLADE_ENV as { multiplayerUrl?: string }).multiplayerUrl ?? '',
	);
}

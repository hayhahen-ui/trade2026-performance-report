// LOCKED — Siteglade server-action client. Do not edit.
//
// Calls a SERVER-SIDE action you declared in src/lib/siteglade/server.ts. The
// action runs on Siteglade's server, where it injects your HIDDEN secret (e.g. a
// Stripe/OpenAI key the owner set in Settings → Secrets) into the outbound
// request — so the secret NEVER ships to the browser and you never handle it here.
//
// What keeps this SAFE on a shared backend (same model as db/auth):
//   * The site is identified by its unguessable, baked `site_key` (sent as the
//     X-Siteglade-Site header) — the server resolves YOUR tenant by key, never from
//     anything the request body/origin claims.
//   * For an action declared `auth: 'authenticated'` your end-user's Supabase access
//     token is sent too; the server requires its tenant claim to match the site_key
//     tenant, so a stolen key alone cannot invoke an authenticated action.
//   * The server returns ONLY the response fields the action's `returns` whitelist
//     names — the raw upstream body (which could reflect the secret/PII) is dropped.
//
// SSR-SAFE: importing this module does nothing; the call only runs in the browser.

import { supabase } from './client';
import {
	backendCoreUrl,
	isBackendCoreMode,
	sitegladeAppKey,
	sitegladeSiteKey,
} from './env';
import { SITEGLADE_ENV } from './env.config';
import { getStoredSession } from './backend-client';

/** Error surfaced to your UI when a server action fails. `.message` is user-safe. */
export class SitegladeServerError extends Error {
	readonly status: number;
	constructor(message: string, status = 0) {
		super(message);
		this.name = 'SitegladeServerError';
		this.status = status;
	}
}

/**
 * The /api/site-fn base, derived from the baked auth gateway URL (which is the
 * sibling .../api/site-auth). Falls back to '' (not configured) when no gateway is
 * baked, so callServerAction throws a clear, user-safe error instead of hitting a
 * wrong origin.
 */
function siteFnBase(): string {
	const authUrl = (SITEGLADE_ENV.authUrl || '').trim();
	if (!authUrl) return '';
	// authUrl ends in /api/site-auth — swap the trailing segment for /api/site-fn.
	return authUrl.replace(/\/api\/site-auth\/?$/, '/api/site-fn');
}

async function accessToken(): Promise<string | null> {
	try {
		const { data } = await supabase.auth.getSession();
		return data.session?.access_token ?? null;
	} catch {
		return null;
	}
}

/**
 * Invoke a declared server action by key. Returns the server-whitelisted result
 * (only the fields your action's `returns` lists). Throws SitegladeServerError on
 * any failure with a user-safe message.
 *
 *   const charge = await callServerAction<{ id: string; status: string }>(
 *     'createCharge',
 *     { amount: 1999, currency: 'usd' },
 *   );
 */
export async function callServerAction<TOut = unknown>(
	actionKey: string,
	input: Record<string, unknown> = {},
): Promise<TOut> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	let base: string;
	if (isBackendCoreMode()) {
		const appKey = sitegladeAppKey();
		if (!appKey) {
			throw new SitegladeServerError('This site is not set up for server actions yet.');
		}
		const u = (backendCoreUrl() || '').trim();
		base = u ? `${u.replace(/\/+$/, '')}/api/site-fn` : '/api/site-fn';
		headers['X-Siteglade-App'] = appKey;
		const session = getStoredSession();
		if (session?.accessToken) headers['Authorization'] = `Bearer ${session.accessToken}`;
	} else {
		base = siteFnBase();
		const siteKey = sitegladeSiteKey();
		if (!base || !siteKey) {
			throw new SitegladeServerError('This site is not set up for server actions yet.');
		}
		headers['X-Siteglade-Site'] = siteKey;
		const token = await accessToken();
		if (token) headers['Authorization'] = `Bearer ${token}`;
	}

	let res: Response;
	try {
		res = await fetch(`${base}/${encodeURIComponent(actionKey)}`, {
			method: 'POST',
			headers,
			body: JSON.stringify({ input }),
		});
	} catch {
		throw new SitegladeServerError(
			'Could not reach the server. Check your connection and try again.',
		);
	}

	let payload: unknown = null;
	try {
		payload = await res.json();
	} catch {
		payload = null;
	}

	if (!res.ok) {
		const upstreamMessage =
			payload &&
			typeof payload === 'object' &&
			'error' in payload &&
			typeof (payload as { error?: { message?: unknown } }).error?.message === 'string'
				? (payload as { error: { message: string } }).error.message
				: '';
		const message = upstreamMessage || 'The server action failed. Please try again.';
		throw new SitegladeServerError(message, res.status);
	}

	const data =
		payload && typeof payload === 'object' && 'data' in payload
			? (payload as { data: unknown }).data
			: payload;
	return data as TOut;
}

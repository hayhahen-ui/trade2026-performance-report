// LOCKED — Siteglade BackendCore client (the per-app isolated backend). Do not edit.
//
// The HTTP transport the locked auth/db helpers use when the site is wired to
// BackendCore (env.config has an appKey). It is framework-neutral and SSR-safe:
// importing it does nothing, and every storage/window access is guarded so it never
// throws during server render. Sessions are bearer-token based (an ES256 access token
// + a rotating opaque refresh token) stored in localStorage; a 401 transparently
// triggers ONE refresh-and-retry. The app is identified by the baked appKey sent as
// X-Siteglade-App — the server resolves it to this app's schema; the request body can
// never name another app.

import { backendCoreUrl, sitegladeAppKey } from './env';

const PREFIX = '/api/v1';
const STORAGE_KEY = 'siteglade-auth';

export interface BackendUser {
	id: string;
	email: string;
	emailVerified: boolean;
	displayName: string | null;
}

export interface SessionData {
	user: BackendUser;
	accessToken: string;
	refreshToken: string;
	expiresInSec: number;
}

interface StoredSession {
	accessToken: string;
	refreshToken: string;
	user: BackendUser | null;
}

interface ApiEnvelope<T> {
	success: boolean;
	data?: T;
	error?: { message: string; code?: string };
	retryAfterMs?: number;
}

export class BackendError extends Error {
	readonly status: number;
	readonly code?: string;
	readonly retryAfterMs?: number;
	constructor(
		message: string,
		status: number,
		code?: string,
		retryAfterMs?: number,
	) {
		super(message);
		this.name = 'BackendError';
		this.status = status;
		this.code = code;
		this.retryAfterMs = retryAfterMs;
	}
}

function base(): string {
	const u = backendCoreUrl();
	return u ? u.replace(/\/+$/, '') : '';
}

function endpoint(path: string): string {
	return `${base()}${PREFIX}${path}`;
}

// ── Session storage (localStorage; SSR-safe) ───────────────────────────────────

/**
 * Where the session lives instead of localStorage. A mobile app has none: its
 * native-auth.ts keeps the session in the phone's keychain (expo-secure-store)
 * and hands this module a synchronous copy.
 */
export interface SessionStore {
	read(): string | null;
	write(value: string | null): void;
}

let sessionStore: SessionStore | null = null;

/** Keep the session in `store` instead of localStorage (a mobile app). */
export function setSessionStore(store: SessionStore): void {
	sessionStore = store;
}

function readStored(): StoredSession | null {
	if (!sessionStore && typeof localStorage === 'undefined') return null;
	try {
		const raw = sessionStore
			? sessionStore.read()
			: localStorage.getItem(STORAGE_KEY);
		return raw ? (JSON.parse(raw) as StoredSession) : null;
	} catch {
		return null;
	}
}

type Listener = (user: BackendUser | null) => void;
const listeners = new Set<Listener>();
let storageBound = false;

function emit(user: BackendUser | null): void {
	for (const l of listeners) {
		try {
			l(user);
		} catch {
			/* a listener throwing must not break others */
		}
	}
}

export function onBackendAuthChange(cb: Listener): () => void {
	listeners.add(cb);
	// React to sign-in/out in OTHER tabs too.
	if (
		!storageBound &&
		typeof window !== 'undefined' &&
		typeof window.addEventListener === 'function'
	) {
		storageBound = true;
		window.addEventListener('storage', (e) => {
			if (e.key === STORAGE_KEY) emit(readStored()?.user ?? null);
		});
	}
	return () => listeners.delete(cb);
}

export function getStoredSession(): StoredSession | null {
	return readStored();
}

export function getStoredUser(): BackendUser | null {
	return readStored()?.user ?? null;
}

export function setStoredSession(s: StoredSession | null): void {
	if (sessionStore) {
		try {
			sessionStore.write(s ? JSON.stringify(s) : null);
		} catch {
			/* the keychain refused — the session lives for this run only */
		}
	} else if (typeof localStorage !== 'undefined') {
		try {
			if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
			else localStorage.removeItem(STORAGE_KEY);
		} catch {
			/* storage disabled (private mode) — degrade to in-memory only */
		}
	}
	emit(s?.user ?? null);
}

/** Adopt a fresh session returned by the auth endpoints. */
export function adoptSession(d: SessionData): void {
	setStoredSession({
		accessToken: d.accessToken,
		refreshToken: d.refreshToken,
		user: d.user,
	});
}

export function clearSession(): void {
	setStoredSession(null);
}

// ── HTTP ───────────────────────────────────────────────────────────────────────

// Every request carries a hard deadline. A fetch with no timeout can hang for
// minutes (proxy black-holes, a dead preview tunnel, flaky mobile networks) —
// and the very first hung call is usually /auth/me, which left the app on its
// boot spinner forever. Auth + db calls are sub-second server-side, so 20s is
// generous; on expiry the request fails like any network error and the UI
// resolves (e.g. the auth gate renders signed-out instead of spinning).
const REQUEST_TIMEOUT_MS = 20_000;

async function rawFetch(
	path: string,
	init: RequestInit,
	withAuth: boolean,
	signal?: AbortSignal,
): Promise<Response> {
	const headers = new Headers(init.headers);
	const appKey = sitegladeAppKey();
	if (appKey) headers.set('X-Siteglade-App', appKey);
	if (init.body && !headers.has('Content-Type')) {
		headers.set('Content-Type', 'application/json');
	}
	if (withAuth) {
		const s = readStored();
		if (s?.accessToken) headers.set('Authorization', `Bearer ${s.accessToken}`);
	}
	return fetch(endpoint(path), {
		...init,
		headers,
		...(signal ? { signal } : {}),
	});
}

/**
 * One request attempt under the deadline: fetch + parse the JSON envelope. The
 * timer spans BOTH the connection and the body read, so a response that stalls
 * mid-body cannot hang the caller either.
 */
async function fetchEnvelope<T>(
	path: string,
	init: RequestInit,
	withAuth: boolean,
): Promise<{ res: Response; env: ApiEnvelope<T> }> {
	const controller =
		typeof AbortController !== 'undefined' ? new AbortController() : undefined;
	const timer = controller
		? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
		: undefined;
	try {
		const res = await rawFetch(path, init, withAuth, controller?.signal);
		const env = (await res.json().catch(() => ({}))) as ApiEnvelope<T>;
		return { res, env };
	} catch (err) {
		if (controller?.signal.aborted) {
			throw new BackendError(
				'The request timed out. Please try again.',
				0,
				'timeout',
			);
		}
		throw err;
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

async function tryRefresh(): Promise<boolean> {
	const s = readStored();
	if (!s?.refreshToken) return false;
	try {
		const { res, env } = await fetchEnvelope<SessionData>(
			'/auth/refresh',
			{
				method: 'POST',
				body: JSON.stringify({ refreshToken: s.refreshToken }),
			},
			false,
		);
		if (res.ok && env.success && env.data) {
			adoptSession(env.data);
			return true;
		}
	} catch {
		/* fall through to clearing the session */
	}
	clearSession();
	return false;
}

/**
 * Perform a BackendCore API request and unwrap the { success, data } envelope. With
 * `auth: true`, attaches the bearer token and retries ONCE after a transparent refresh
 * on a 401. Throws BackendError on a non-2xx / unsuccessful envelope, and after
 * REQUEST_TIMEOUT_MS with code 'timeout' (each attempt gets its own deadline).
 */
export async function apiRequest<T>(
	path: string,
	init: RequestInit = {},
	opts: { auth?: boolean } = {},
): Promise<T> {
	const auth = opts.auth ?? false;
	let { res, env } = await fetchEnvelope<T>(path, init, auth);
	if (res.status === 401 && auth && (await tryRefresh())) {
		({ res, env } = await fetchEnvelope<T>(path, init, true));
	}
	if (!res.ok || !env.success) {
		throw new BackendError(
			env.error?.message ?? `Request failed (${res.status}).`,
			res.status,
			env.error?.code,
			env.retryAfterMs,
		);
	}
	return env.data as T;
}

/**
 * Full-page OAuth fallback: when the Google callback redirected back to the site with
 * the tokens in the URL fragment (#sg_oauth=…), adopt them and populate the user from
 * /auth/me, then clean the URL. Returns true when a session was adopted. No-op on the
 * server or when no fragment is present (the framed-popup flow uses postMessage instead).
 */
export async function consumeOAuthRedirect(): Promise<boolean> {
	// A mobile app has a window but no location: its sign-in returns through
	// native-auth.ts instead.
	if (typeof window === 'undefined' || !window.location) return false;
	const hash = window.location.hash || '';
	if (hash.indexOf('sg_oauth=') < 0) return false;
	try {
		const params = new URLSearchParams(hash.replace(/^#/, ''));
		const raw = params.get('sg_oauth');
		if (!raw) return false;
		const parsed = JSON.parse(raw) as {
			accessToken?: string;
			refreshToken?: string;
		};
		if (!parsed.accessToken || !parsed.refreshToken) return false;
		setStoredSession({
			accessToken: parsed.accessToken,
			refreshToken: parsed.refreshToken,
			user: null,
		});
		try {
			history.replaceState(
				null,
				'',
				window.location.pathname + window.location.search,
			);
		} catch {
			/* ignore */
		}
		try {
			const data = await apiRequest<{ user: BackendUser }>(
				'/auth/me',
				{},
				{ auth: true },
			);
			const s = readStored();
			if (s) setStoredSession({ ...s, user: data.user });
		} catch {
			/* the token is adopted; user will resolve on next /auth/me */
		}
		return true;
	} catch {
		return false;
	}
}

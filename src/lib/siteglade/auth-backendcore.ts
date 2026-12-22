// LOCKED — Siteglade BackendCore auth helpers. Do not edit.
//
// The implementation behind the locked auth.* API when the site runs on BackendCore
// (the per-app isolated backend). Talks to /api/v1/auth/* via backend-client. Mirrors
// the Supabase auth surface so generated login/signup/reset screens are unchanged.
// Errors are mapped to SitegladeAuthError (what those screens catch).

import {
	adoptSession,
	apiRequest,
	BackendError,
	clearSession,
	consumeOAuthRedirect,
	getStoredSession,
	getStoredUser,
	onBackendAuthChange,
	type BackendUser,
	type SessionData,
} from './backend-client';
import { backendCoreUrl } from './env';
import {
	SitegladeAuthError,
	type AuthCredentials,
	type AuthResult,
} from './auth';

const OAUTH_MESSAGE_TYPE = 'siteglade:oauth';

export async function bcGetAuthMethods(): Promise<{
	emailPasswordEnabled: boolean;
	googleEnabled: boolean;
	signupEnabled: boolean;
}> {
	return apiRequest('/auth/methods');
}

function mapError(e: unknown): never {
	if (e instanceof BackendError) {
		throw new SitegladeAuthError(e.message, {
			status: e.status,
			captchaRequired: e.code === 'captcha_required',
		});
	}
	throw e;
}

function toAuthResult(d: SessionData): AuthResult {
	return {
		user: d.user as unknown as AuthResult['user'],
		session: {
			access_token: d.accessToken,
			refresh_token: d.refreshToken,
		} as unknown as AuthResult['session'],
		// The isolated backend ALWAYS issues a usable session on signup and does not
		// require email confirmation before sign-in, so the user is signed in right away.
		// needsEmailConfirmation means "no session — confirm first", which is only true
		// if no access token came back. (An unverified email is fine; a verify mail is
		// still sent best-effort when email delivery is configured.)
		needsEmailConfirmation: !d.accessToken,
	};
}

export async function bcSignUp(creds: AuthCredentials): Promise<AuthResult> {
	try {
		const data = await apiRequest<SessionData>(
			'/auth/signup',
			{
				method: 'POST',
				body: JSON.stringify({
					email: creds.email,
					password: creds.password,
					captchaToken: creds.captchaToken,
				}),
			},
			{ auth: false },
		);
		adoptSession(data);
		return toAuthResult(data);
	} catch (e) {
		mapError(e);
	}
}

export async function bcSignIn(creds: AuthCredentials): Promise<AuthResult> {
	try {
		const data = await apiRequest<SessionData>(
			'/auth/signin',
			{
				method: 'POST',
				body: JSON.stringify({
					email: creds.email,
					password: creds.password,
					captchaToken: creds.captchaToken,
				}),
			},
			{ auth: false },
		);
		adoptSession(data);
		return toAuthResult(data);
	} catch (e) {
		mapError(e);
	}
}

export async function bcSignOut(): Promise<void> {
	const s = getStoredSession();
	try {
		await apiRequest(
			'/auth/signout',
			{
				method: 'POST',
				body: JSON.stringify({ refreshToken: s?.refreshToken }),
			},
			{ auth: false },
		);
	} catch {
		/* best-effort; we clear locally regardless */
	} finally {
		clearSession();
	}
}

export async function bcResetPassword(
	email: string,
	redirectTo?: string,
): Promise<void> {
	const redirect =
		redirectTo ??
		(typeof window !== 'undefined' && window.location
			? `${window.location.origin}/auth/reset`
			: undefined);
	try {
		await apiRequest(
			'/auth/password/reset-request',
			{ method: 'POST', body: JSON.stringify({ email, redirect }) },
			{ auth: false },
		);
	} catch (e) {
		mapError(e);
	}
}

/**
 * Complete a password change. On the reset-link page the URL carries ?token= (or a
 * #token=) — we confirm the reset with it. While signed in with no token, a current
 * password is required, which this signature does not carry, so we surface a clear
 * actionable error (the settings UI should use the dedicated change-password form).
 */
export async function bcUpdatePassword(newPassword: string): Promise<void> {
	const token = resetTokenFromUrl();
	try {
		if (token) {
			await apiRequest(
				'/auth/password/reset-confirm',
				{
					method: 'POST',
					body: JSON.stringify({ token, password: newPassword }),
				},
				{ auth: false },
			);
			return;
		}
		throw new SitegladeAuthError(
			'Open the password-reset link from your email to set a new password.',
			{ status: 400 },
		);
	} catch (e) {
		mapError(e);
	}
}

function resetTokenFromUrl(): string | undefined {
	if (typeof window === 'undefined') return undefined;
	try {
		const q = new URLSearchParams(window.location.search);
		const fromQuery = q.get('token');
		if (fromQuery) return fromQuery;
		const h = new URLSearchParams(
			(window.location.hash || '').replace(/^#/, ''),
		);
		return h.get('token') ?? undefined;
	} catch {
		return undefined;
	}
}

// A full-page Google sign-in returns with the session in the URL fragment.
// Everything that reads the signed-in user waits until it is adopted: useUser asks
// getUser() before it subscribes, so a protected page saw "signed out" and sent the
// person back to /login a moment before the session arrived (the owner, 2026-10-15).
let oauthAdoption: Promise<boolean> | null = null;
function adoptOAuthRedirect(): Promise<boolean> {
	oauthAdoption ??= consumeOAuthRedirect().catch(() => false);
	return oauthAdoption;
}

export async function bcGetUser(): Promise<BackendUser | null> {
	await adoptOAuthRedirect();
	const cached = getStoredUser();
	if (cached) return cached;
	// No cached user but maybe a token (e.g. just adopted): validate via /auth/me.
	if (!getStoredSession()) return null;
	try {
		const data = await apiRequest<{ user: BackendUser }>(
			'/auth/me',
			{},
			{ auth: true },
		);
		return data.user;
	} catch {
		return null;
	}
}

export function bcOnAuthChange(
	cb: (user: BackendUser | null) => void,
): () => void {
	const unsub = onBackendAuthChange(cb);
	// Adopt a full-page OAuth redirect (if any), then fire the initial state.
	void adoptOAuthRedirect().finally(() => cb(getStoredUser()));
	return unsub;
}

// ── Google OAuth (popup + postMessage for the framed preview; full-page otherwise) ──

function isFramed(): boolean {
	if (typeof window === 'undefined') return false;
	try {
		return window.top != null && window.top !== window.self;
	} catch {
		return true;
	}
}

/**
 * A mobile app's own Google sign-in through the phone's system browser, which
 * native-auth.ts registers once the app has prepared its sign-in. Null on the
 * web, where the popup and full-page flows below apply.
 */
let nativeGoogleSignIn: (() => Promise<void>) | null = null;

export function setNativeGoogleSignIn(
	handler: (() => Promise<void>) | null,
): void {
	nativeGoogleSignIn = handler;
}

export async function bcSignInWithGoogle(redirectTo?: string): Promise<void> {
	if (nativeGoogleSignIn) return nativeGoogleSignIn();
	if (typeof window === 'undefined') return;
	const framed = isFramed();
	// Open the popup FIRST — synchronously, while the click's user-gesture task is
	// still on the stack. Browsers only honour window.open() during that task, so
	// opening it AFTER the /auth/oauth/google/start round-trip (which is what this
	// did) gets it blocked by every popup blocker. Blocked meant falling back to
	// location.assign(), which inside the framed preview navigates the iframe itself
	// to accounts.google.com — a page that refuses to be framed, so the preview just
	// went blank. Park the window on about:blank now and navigate it once the
	// authorize URL comes back.
	const popup = framed
		? window.open('', 'siteglade-oauth', 'popup,width=480,height=640')
		: null;
	// TWO different things that were conflated, and the conflation is exactly why a
	// preview sign-in could never land:
	//   * `oauthRedirect` — the URL the OAuth callback is allowed to return the SESSION
	//     to. It must be THIS window's own origin, because this window is what has to
	//     receive it. Inside the framed preview that is the preview host; taking the
	//     baked published origin instead aims the token postMessage at a window the
	//     user is not in, and the browser silently drops it.
	//   * `redirectTo` — where the PERSON should end up once signed in. That is the
	//     caller's business and is applied at the very end.
	//   * Not framed (the published site, its Vercel address, a share link, the
	//     preview in its own tab), the session comes back in a full-page redirect
	//     to the page the person should land on, on the address they are using
	//     right now; the server keeps it there when that address belongs to the
	//     site and otherwise sends them to the same page of the published site.
	const here = window.location.origin;
	const oauthRedirect = framed
		? here
		: new URL(
				redirectTo ?? `${window.location.pathname}${window.location.search}`,
				here,
			).toString();
	const redirect = oauthRedirect;
	// The ONLY origin allowed to deliver the OAuth result via postMessage is the origin
	// that served the callback page — the BackendCore host (or same-origin when the API
	// is served same-origin). Pinning this stops any other framed window from injecting a
	// forged token message even if it learned the nonce (finding #3).
	const expectedMessageOrigin = (() => {
		const base = backendCoreUrl();
		if (base) {
			try {
				return new URL(base).origin;
			} catch {
				/* malformed baked base — fall through to same-origin */
			}
		}
		return typeof window !== 'undefined' ? window.location.origin : '';
	})();
	let url: string;
	let nonce: string;
	try {
		const started = await apiRequest<{ url: string; nonce: string }>(
			'/auth/oauth/google/start',
			{ method: 'POST', body: JSON.stringify({ redirect }) },
			{ auth: false },
		);
		url = started.url;
		nonce = started.nonce;
	} catch (e) {
		try {
			popup?.close();
		} catch {
			/* already gone */
		}
		mapError(e);
	}

	// Not framed (a real deployed site): a plain top-level redirect is the right
	// flow — the callback sends the browser straight back with the session.
	if (!framed) {
		try {
			popup?.close();
		} catch {
			/* already gone */
		}
		window.location.assign(url);
		return;
	}
	if (!popup) {
		// Framed AND blocked. Navigating the frame to Google is not an option (it
		// sends X-Frame-Options: DENY and the preview would go blank), so say what
		// actually happened instead of failing mutely.
		throw new SitegladeAuthError(
			'Your browser blocked the Google sign-in window. Allow pop-ups for this page, then try again.',
		);
	}
	popup.location.replace(url);

	let signedIn = false;
	await new Promise<void>((resolve, reject) => {
		let settled = false;
		const finish = (err?: Error) => {
			if (settled) return;
			settled = true;
			window.removeEventListener('message', onMsg);
			clearInterval(timer);
			if (err) reject(err);
			else resolve();
		};
		const onMsg = (e: MessageEvent) => {
			// Pin the sender origin first: only the BackendCore/callback origin may
			// deliver tokens, regardless of the nonce (defense-in-depth, finding #3).
			if (expectedMessageOrigin && e.origin !== expectedMessageOrigin) return;
			const m = e.data as
				| {
						type?: string;
						ok?: boolean;
						nonce?: string;
						accessToken?: string;
						refreshToken?: string;
						user?: BackendUser;
						error?: string;
				  }
				| undefined;
			if (!m || m.type !== OAUTH_MESSAGE_TYPE) return;
			if (nonce && m.nonce !== nonce) return;
			if (m.ok && m.accessToken && m.refreshToken) {
				adoptSession({
					accessToken: m.accessToken,
					refreshToken: m.refreshToken,
					user: m.user ?? null,
					expiresInSec: 3600,
				} as SessionData);
				signedIn = true;
				finish();
			} else {
				finish(new SitegladeAuthError(m.error || 'Google sign-in failed.'));
			}
		};
		window.addEventListener('message', onMsg);
		const timer = setInterval(() => {
			if (popup.closed) finish();
		}, 500);
	});

	// Parity with the email/password path, which navigates on success (the
	// SitegladeAuth scaffold's handleAuthSuccess → window.location.assign). The Google
	// popup only adopts the session and fires onAuthChange, so without this the caller
	// is left sitting exactly where they were.
	//
	// Reloading is NOT good enough on a dedicated login page: /login renders the auth
	// form unconditionally, so a reload just re-renders the form — signed in, but with
	// nothing routing the person onward. That is the "I logged in with Google and I am
	// still on the login screen" symptom. So when the caller told us where the person
	// belongs, GO there; only fall back to a reload when it didn't (e.g. a sign-in
	// button in a header, where staying put and re-rendering IS the right outcome).
	//
	// Only ever on a REAL sign-in — never when the popup was merely closed — and always
	// within this document, so the framed preview is never navigated away from.
	if (signedIn && typeof window !== 'undefined') {
		if (redirectTo) window.location.assign(redirectTo);
		else window.location.reload();
	}
}

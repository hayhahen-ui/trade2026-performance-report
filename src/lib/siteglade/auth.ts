// LOCKED — Siteglade managed auth. Do not edit.
//
// Drop-in auth for your generated site, backed by the per-app ISOLATED backend.
// Accounts are PER-APP: an account created here does not exist on any other generated
// site, and sign-in only ever checks THIS app's users. The same email can sign up
// independently on different apps — they are fully isolated. All calls go to
// /api/v1/auth/* with this app's baked key; the server scopes everything to THIS app,
// so another app's accounts are structurally unreachable.
//
// You never write auth/session/password/token logic — restyle the injected
// <SitegladeAuth> components; they call into these helpers.

import type { Session, User } from '@supabase/supabase-js';
import { turnstileSiteKey } from './env';
import type { BackendUser } from './backend-client';
import {
	bcGetUser,
	bcGetAuthMethods,
	bcOnAuthChange,
	bcResetPassword,
	bcSignIn,
	bcSignInWithGoogle,
	bcSignOut,
	bcSignUp,
	bcUpdatePassword,
} from './auth-backendcore';

/**
 * The public Cloudflare Turnstile site key, or undefined when the platform does not
 * enforce a CAPTCHA. The login/signup UI renders the Turnstile widget only when present.
 */
export function getCaptchaSiteKey(): string | undefined {
	return turnstileSiteKey();
}

export interface AuthCredentials {
	email: string;
	password: string;
	/** CAPTCHA token, passed through when the platform CAPTCHA is on. */
	captchaToken?: string;
}

export interface AuthResult {
	user: User | null;
	session: Session | null;
	/** True when signup succeeded but an email confirmation is still pending. */
	needsEmailConfirmation?: boolean;
}

/**
 * Auth error surfaced to the UI. Generated auth screens `catch (e instanceof
 * SitegladeAuthError)`. `captchaRequired` is set when a CAPTCHA is required; `.message`
 * is always user-safe.
 */
export class SitegladeAuthError extends Error {
	readonly captchaRequired: boolean;
	readonly status: number;
	constructor(
		message: string,
		opts: { captchaRequired?: boolean; status?: number } = {},
	) {
		super(message);
		this.name = 'SitegladeAuthError';
		this.captchaRequired = Boolean(opts.captchaRequired);
		this.status = opts.status ?? 0;
	}
}

/** Create an account for THIS app (per-app; never shared with another site). */
export async function signUp(creds: AuthCredentials): Promise<AuthResult> {
	return bcSignUp(creds);
}

/** Sign in to THIS app. Only ever checks this app's own users. */
export async function signIn(creds: AuthCredentials): Promise<AuthResult> {
	return bcSignIn(creds);
}

/**
 * Sign in with Google. One platform OAuth client serves every app (the Google identity
 * creates a SEPARATE account per app). In the framed live preview the helper opens
 * Google in a top-level popup and adopts the session via postMessage; a real deployed
 * site uses a normal full-page redirect.
 */
export async function signInWithGoogle(redirectTo?: string): Promise<void> {
	return bcSignInWithGoogle(redirectTo);
}

/** Public method availability configured by the website owner. */
export async function getAuthMethods(): Promise<{
	emailPasswordEnabled: boolean;
	googleEnabled: boolean;
	signupEnabled: boolean;
}> {
	return bcGetAuthMethods();
}

/** Send a branded password-reset email (best-effort if email isn't configured yet). */
export async function resetPassword(
	emailAddress: string,
	redirectTo?: string,
): Promise<void> {
	return bcResetPassword(emailAddress, redirectTo);
}

/** Set a new password (after following a reset link / while signed in). */
export async function updatePassword(newPassword: string): Promise<void> {
	return bcUpdatePassword(newPassword);
}

export async function signOut(): Promise<void> {
	return bcSignOut();
}

/** The currently signed-in user, or null. */
export async function getUser(): Promise<User | null> {
	return (await bcGetUser()) as unknown as User | null;
}

/**
 * Subscribe to auth state changes; returns an unsubscribe function. Safe to call inside
 * a React effect (never throws).
 */
export function onAuthChange(
	callback: (user: User | null) => void,
): () => void {
	return bcOnAuthChange(
		callback as unknown as (user: BackendUser | null) => void,
	);
}

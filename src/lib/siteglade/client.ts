// LOCKED — Siteglade managed backend client. Do not edit.
//
// This file is injected into your generated site by Siteglade and is on the
// platform's forbidden-write list: the agent cannot change it, and it cannot be
// removed. It creates the ONE Supabase browser client your app uses.
//
// It only ever holds the PUBLIC anon key. That is safe by design: every table is
// protected by Row Level Security, so the anon key can read/write nothing it is
// not entitled to. The privileged service_role key is server-only and never
// reaches the browser bundle.
//
// FRAMEWORK-NEUTRAL: the public config is read through ./env, which resolves
// either Next's process.env.NEXT_PUBLIC_* or Vite's import.meta.env.VITE_*, so
// the SAME client works whether the generated site is Next.js or Vite + React.
//
// SSR-SAFE BY DESIGN: importing this module does NOTHING — no client is created
// and no error is thrown at import time. The Supabase client is built LAZILY on
// first real use (always in the browser, inside event handlers / effects). That
// matters because Next.js server-renders/prerenders your pages: a page that
// imports `db`/`auth` (e.g. a Navbar showing signed-in state) must render on the
// server even when the public env is not present, instead of crashing the whole
// page. The env is validated only when the client is actually needed.
//
// supabase-js options follow the official guidance for a browser SPA using the
// PKCE flow (https://supabase.com/docs/reference/javascript/initializing,
// https://supabase.com/docs/guides/auth/sessions/pkce-flow).

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseUrl, supabaseAnonKey } from './env';

let browserClient: SupabaseClient | null = null;

/** The shared Supabase browser client (singleton), created on first use. */
export function getSitegladeClient(): SupabaseClient {
	if (browserClient) return browserClient;
	const url = supabaseUrl();
	const anonKey = supabaseAnonKey();
	if (!url || !anonKey) {
		throw new Error(
			'Siteglade backend is not configured: the public Supabase URL / anon key are missing ' +
				'(VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY on Vite, or NEXT_PUBLIC_SUPABASE_URL / ' +
				'NEXT_PUBLIC_SUPABASE_ANON_KEY on Next.js).',
		);
	}
	browserClient = createClient(url, anonKey, {
		auth: {
			flowType: 'pkce',
			detectSessionInUrl: true,
			persistSession: true,
			autoRefreshToken: true,
			// MUST stay distinct from the BackendCore session key ('siteglade-auth' in
			// backend-client.ts). They previously collided: GoTrue, on init, reads its
			// storageKey, fails to parse the BackendCore token as a GoTrue session, and
			// DELETES the key — wiping the isolated-backend session and bouncing the user
			// back to login. Separate namespaces so a (legacy) Supabase client can never
			// touch the BackendCore session.
			storageKey: 'siteglade-sb-auth',
		},
	});
	return browserClient;
}

/**
 * Whether the public backend config is present, WITHOUT building the client or
 * throwing. Read-path helpers use this to degrade gracefully (treat the user as
 * signed-out) when a deploy is missing env, instead of crashing the page — a
 * synchronous throw inside a React effect (e.g. onAuthChange) would otherwise
 * surface as "Application error: a client-side exception".
 */
export function isSitegladeBackendConfigured(): boolean {
	return Boolean(supabaseUrl() && supabaseAnonKey());
}

// INTERNAL — used ONLY by the locked db/auth/storage runtime. Generated app code
// must NEVER import `supabase` from this module: on managed (BackendCore) sites no
// Supabase config is baked, so the first property access throws at runtime even
// though it typechecks — use `db`, `storage`, and the named auth functions instead.
// It is a lazy proxy: the real client is created on FIRST property access — never
// at import — so importing this module (via db/auth) is side-effect-free and
// SSR/prerender never touches Supabase or throws.
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
	get(_target, prop) {
		const client = getSitegladeClient() as unknown as Record<
			string | symbol,
			unknown
		>;
		const value = client[prop];
		return typeof value === 'function'
			? (value as (...args: unknown[]) => unknown).bind(client)
			: value;
	},
});

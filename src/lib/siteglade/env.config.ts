// LOCKED — Siteglade managed backend PUBLIC config. SERVER-GENERATED; do not edit.
// Public, client-safe values only (the anon key is RLS-protected). No secrets.
// Baked as literals so the locked runtime needs no process.env / import.meta.

export interface SitegladePublicEnv {
	supabaseUrl: string;
	supabaseAnonKey: string;
	authUrl: string;
	siteKey: string;
	turnstileSiteKey: string;
	// OPTIONAL stable public site origin (auth.ts targets it for OAuth callbacks).
	siteUrl?: string;
	// BackendCore: when appKey is present the locked client uses the per-app
	// isolated backend (/api/v1/*) instead of the shared Supabase project.
	backendUrl?: string;
	appKey?: string;
	// Siteglade Multiplayer, only in a game that uses multiplayer.ts.
	multiplayerUrl?: string;
}

export const SITEGLADE_ENV: SitegladePublicEnv = {
	supabaseUrl: "",
	supabaseAnonKey: "",
	authUrl: "https://api.siteglade.page/api/site-auth",
	siteKey: "4151095085723f44bd42485c78d344e5eff16ec4b4b6bece6da35590bf8957bc",
	turnstileSiteKey: "",
	siteUrl: "https://pch7eec21a15.siteglade.page",
	backendUrl: "https://api.siteglade.page",
	appKey: "3UbLk6FPN2f_sUGl0TrjZ2G1FceIEU0WxGMXcgYINPI",
};

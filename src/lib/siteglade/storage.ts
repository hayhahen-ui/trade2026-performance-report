// LOCKED — Siteglade managed file/image storage. Do not edit.
//
// A tiny, safe wrapper over per-user file/image storage for your generated site
// (avatars, attachments, gallery images, document uploads). Every call goes
// through the Siteglade SERVER, which is the only holder of the privileged storage
// credential — exactly like email.send() and the server-action client (fn.ts):
//
//   * This file holds NO service key and never talks to Supabase Storage directly.
//     It POSTs to /api/site-storage/* with this site's baked, unguessable site_key
//     (the X-Siteglade-Site header) AND your end-user's Supabase access token
//     (Authorization: Bearer). The server resolves YOUR tenant from the key,
//     verifies the token's OWNER (and that its tenant matches the key), then does
//     the file I/O under {tenant}/{owner}/… on your behalf.
//   * Files live in the private `app-files` bucket. There is NO anonymous/public
//     read — every byte is reached through a short-lived SIGNED URL the server
//     mints only for an object you are allowed to read.
//   * Each object's path is {tenant}/{owner}/... and is BUILT FOR YOU on the
//     server from your verified identity. You never pass tenant_id or owner_id, and
//     you cannot forge them — the server rejects any path outside your own tenant +
//     user folder.
//   * You only ever see/modify YOUR own files within YOUR site. A "public" file is
//     public only WITHIN this one site, never across sites.
//
// You store the returned `path` (NOT a signed URL — those expire) on your record,
// and resolve a fresh signed URL at render time with storage.signedUrl(path) (or
// the <UploadedImage> scaffold component, which does this for you).
//
// Cross-site / cross-user isolation is enforced by the SERVER from your verified
// JWT + site_key, not by this file: even a hand-crafted request can never reach
// another tenant's or another user's folder, because the server computes the
// allowed prefix from the authenticated identity and rejects anything outside it.

import { supabase, isSitegladeBackendConfigured } from './client';
import {
	backendCoreUrl,
	isBackendCoreMode,
	sitegladeAppKey,
	sitegladeAuthUrl,
	sitegladeSiteKey,
} from './env';
import { getStoredSession } from './backend-client';

/** Default signed-URL lifetime (seconds). Refresh before this elapses. */
const DEFAULT_SIGNED_TTL = 3600;

// Client-side guard rails for good UX. The server enforces a HARD, un-bypassable
// ceiling (file_size_limit + allowed_mime_types on the bucket); these are only a
// fast, friendly pre-check so the user sees a clear message instead of a generic
// upload rejection. Keep them in sync with the bucket limits.
const MAX_BYTES = 25 * 1024 * 1024; // 25 MB
const ALLOWED_MIME = new Set<string>([
	'image/png',
	'image/jpeg',
	'image/webp',
	'image/gif',
	'application/pdf',
]);

export interface UploadOptions {
	/**
	 * Logical area this file belongs to (e.g. the entity it is attached to). Adds a
	 * grouping segment to the path; it never affects isolation.
	 */
	entity?: string;
	/**
	 * Who in YOUR site can read this file:
	 *   - 'owner'  (default) — only you can read it (private per user).
	 *   - 'public'           — anyone signed in to THIS site can read it (e.g. a
	 *                          shared gallery / public avatar). Still NEVER visible
	 *                          to another site; only the author can overwrite/delete.
	 */
	visibility?: 'owner' | 'public';
	/** Overwrite an existing object at the same path instead of erroring. */
	upsert?: boolean;
	/** Override the content type (defaults to the File's own type). */
	contentType?: string;
}

export interface UploadResult {
	/** The stored object path. PERSIST THIS on your record — not the signed URL. */
	path: string;
	/** A signed URL you can use right now (expires; re-mint with signedUrl()). */
	signedUrl: string;
}

export interface ListItem {
	name: string;
	id?: string;
	updatedAt?: string;
	createdAt?: string;
	size?: number;
}

export interface ListOptions {
	/** Logical area to list within (matches the `entity` used at upload). */
	entity?: string;
	/** Only 'owner' (your private files, default) or 'public' files. */
	visibility?: 'owner' | 'public';
	/** Max items to return. */
	limit?: number;
	/** Offset for paging. */
	offset?: number;
}

/**
 * The /api/site-storage base, derived from the baked auth-gateway URL (its sibling
 * .../api/site-auth). Returns '' (not configured) when no gateway is baked, so the
 * helpers throw a clear, user-safe error instead of hitting a wrong origin.
 */
function storageBase(): string {
	const authUrl = (sitegladeAuthUrl() || '').trim();
	if (!authUrl) return '';
	try {
		const u = new URL(authUrl);
		return `${u.origin}/api/site-storage`;
	} catch {
		// Fall back to a relative path so a same-origin deploy still works.
		return '/api/site-storage';
	}
}

/** The current end-user's Supabase access token (the server verifies it). */
async function accessToken(): Promise<string | null> {
	try {
		const { data } = await supabase.auth.getSession();
		return data.session?.access_token ?? null;
	} catch {
		return null;
	}
}

/**
 * Build the storage request context (base URL + auth headers), dual-mode. In
 * BackendCore mode it sends X-Siteglade-App (the baked appKey) + the BackendCore
 * access token; otherwise the legacy X-Siteglade-Site (site_key) + Supabase token.
 * Throws a clear error when not signed in / unconfigured.
 */
async function authContext(): Promise<{ base: string; auth: Record<string, string> }> {
	if (isBackendCoreMode()) {
		const appKey = sitegladeAppKey();
		const session = getStoredSession();
		if (!appKey) throw new Error('This site is not set up for file storage yet.');
		if (!session?.accessToken) {
			throw new Error('You must be signed in to upload or read files.');
		}
		const u = (backendCoreUrl() || '').trim();
		const base = u ? `${u.replace(/\/+$/, '')}/api/site-storage` : '/api/site-storage';
		return {
			base,
			auth: { 'X-Siteglade-App': appKey, Authorization: `Bearer ${session.accessToken}` },
		};
	}
	const base = storageBase();
	const siteKey = sitegladeSiteKey();
	if (!base || !siteKey) {
		throw new Error('This site is not set up for file storage yet.');
	}
	const token = await accessToken();
	if (!token) {
		throw new Error('You must be signed in to upload or read files.');
	}
	return {
		base,
		auth: { 'X-Siteglade-Site': siteKey, Authorization: `Bearer ${token}` },
	};
}

interface ApiEnvelope<T> {
	success?: boolean;
	data?: T;
	error?: { message?: string };
}

/** Parse the server envelope; throw the server's user-safe message on failure. */
async function unwrap<T>(res: Response, fallbackMsg: string): Promise<T> {
	let json: ApiEnvelope<T> | null = null;
	try {
		json = (await res.json()) as ApiEnvelope<T>;
	} catch {
		json = null;
	}
	if (!res.ok || !json?.success) {
		throw new Error(json?.error?.message || fallbackMsg);
	}
	return json.data as T;
}

export const storage = {
	/**
	 * Upload a file. The path is built for you on the server as
	 *   {tenant}/{owner}/[entity/][public/]{uuid}-{filename}
	 * so you never set tenant/owner and cannot collide with another user. Returns
	 * the stored `path` (persist this) and a ready-to-use signed URL.
	 */
	async upload(file: File, opts: UploadOptions = {}): Promise<UploadResult> {
		if (!file) throw new Error('No file provided.');
		// Friendly client-side pre-checks (the server enforces the hard ceiling).
		if (file.size > MAX_BYTES) {
			throw new Error(
				`That file is too large (max ${Math.round(MAX_BYTES / (1024 * 1024))} MB).`,
			);
		}
		const type = opts.contentType ?? file.type;
		if (type && ALLOWED_MIME.size > 0 && !ALLOWED_MIME.has(type)) {
			throw new Error(`That file type isn't allowed (${type}).`);
		}

		const { base, auth } = await authContext();
		const form = new FormData();
		form.append('file', file);
		if (opts.entity) form.append('entity', opts.entity);
		if (opts.visibility) form.append('visibility', opts.visibility);
		if (opts.upsert) form.append('upsert', 'true');
		if (type) form.append('contentType', type);

		let res: Response;
		try {
			res = await fetch(`${base}/upload`, {
				method: 'POST',
				headers: { ...auth },
				body: form,
			});
		} catch {
			throw new Error('Could not reach the server. Please try again.');
		}
		return unwrap<UploadResult>(res, 'Upload failed.');
	},

	/**
	 * Mint a short-lived signed URL for an object you can read. Use this at render
	 * time; do not persist the URL (it expires). Re-call when it nears expiry.
	 */
	async signedUrl(
		path: string,
		expiresInSec: number = DEFAULT_SIGNED_TTL,
	): Promise<string> {
		const { base, auth } = await authContext();
		let res: Response;
		try {
			res = await fetch(`${base}/signed-url`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...auth },
				body: JSON.stringify({ path, expiresInSec }),
			});
		} catch {
			throw new Error('Could not reach the server. Please try again.');
		}
		const data = await unwrap<{ signedUrl: string }>(
			res,
			'Could not create a link for that file.',
		);
		return data.signedUrl;
	},

	/**
	 * Download an object's bytes as a Blob. Resolves a signed URL (server-gated)
	 * then fetches it — so it is subject to the same per-user/per-site isolation.
	 */
	async download(path: string): Promise<Blob> {
		const url = await this.signedUrl(path);
		let res: Response;
		try {
			res = await fetch(url);
		} catch {
			throw new Error('Could not download that file.');
		}
		if (!res.ok) throw new Error('Could not download that file.');
		return res.blob();
	},

	/** List YOUR files (optionally within an entity / public area). */
	async list(opts: ListOptions = {}): Promise<ListItem[]> {
		const { base, auth } = await authContext();
		let res: Response;
		try {
			res = await fetch(`${base}/list`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...auth },
				body: JSON.stringify({
					entity: opts.entity,
					visibility: opts.visibility,
					limit: opts.limit,
					offset: opts.offset,
				}),
			});
		} catch {
			throw new Error('Could not reach the server. Please try again.');
		}
		const data = await unwrap<{ items: ListItem[] }>(res, 'Could not list your files.');
		return data.items ?? [];
	},

	/** Delete a file you own. */
	async remove(path: string): Promise<void> {
		const { base, auth } = await authContext();
		let res: Response;
		try {
			res = await fetch(`${base}/delete`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...auth },
				body: JSON.stringify({ path }),
			});
		} catch {
			throw new Error('Could not reach the server. Please try again.');
		}
		await unwrap<{ deleted: true }>(res, 'Could not delete that file.');
	},

	/** True when the backend is configured (BackendCore mode, or legacy Supabase). */
	isConfigured(): boolean {
		return isBackendCoreMode() || isSitegladeBackendConfigured();
	},
};

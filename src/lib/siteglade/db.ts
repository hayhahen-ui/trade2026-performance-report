// LOCKED — Siteglade managed backend data API. Do not edit.
//
// A tiny, safe CRUD wrapper over your declared entities, backed by the per-app
// ISOLATED backend. Every call goes to /api/v1/db/* with this app's baked key + your
// session token; the server scopes every row to THIS app and to you:
//
//   * 'owner' entities — you only ever see your own rows (private per user).
//   * 'tenant' entities — every signed-in user of THIS app can read all rows, but
//     only the author can edit/delete their own (shared feed / group chat).
//
// owner_id is taken from your VERIFIED session on the server — you never set or filter
// it and cannot forge it, and another app's data is structurally unreachable.
//
// Records are returned flattened: your declared fields plus id/createdAt/updatedAt.

import {
	bcCreate,
	bcDeclaredVisibility,
	bcGet,
	bcList,
	bcRemove,
	bcUpdate,
} from './db-backendcore';

export interface SitegladeRecord {
	id: string;
	createdAt: string;
	updatedAt: string;
	[field: string]: unknown;
}

export interface ListOptions {
	/** Equality filters on your declared fields, e.g. { done: false }. */
	match?: Record<string, string | number | boolean>;
	/** Field to order by ('createdAt' | 'updatedAt' | a declared field). */
	orderBy?: string;
	/** Ascending order (default false = newest first). */
	ascending?: boolean;
	/** Max rows to return. */
	limit?: number;
}

export const db = {
	/** List records of an entity (already scoped to you/your app by the server). */
	async list<T extends SitegladeRecord = SitegladeRecord>(
		entity: string,
		options: ListOptions = {},
	): Promise<T[]> {
		return bcList<T>(entity, options);
	},

	/** Fetch a single record by id, or null if not visible to you. */
	async get<T extends SitegladeRecord = SitegladeRecord>(
		entity: string,
		id: string,
	): Promise<T | null> {
		return bcGet<T>(entity, id);
	},

	/**
	 * Create a record. owner_id is set by the server from your session (you cannot
	 * forge it). `visibility` is normally OMITTED — the server then applies the
	 * entity's DECLARED visibility from schema.ts (so a `visibility: 'tenant'`
	 * group-chat entity is shared automatically, no per-call flag). Pass it only
	 * for a rare per-row exception:
	 *   - 'owner'  — only the creator sees it (private per user).
	 *   - 'tenant' — every signed-in user of THIS app can read it (e.g. a shared
	 *                group chat / public feed); only the author can still
	 *                edit/delete their own rows.
	 * Cross-app isolation is always enforced regardless of visibility.
	 */
	async create<T extends SitegladeRecord = SitegladeRecord>(
		entity: string,
		values: Record<string, unknown>,
		options: { visibility?: 'owner' | 'tenant' } = {},
	): Promise<T> {
		return bcCreate<T>(entity, values, options);
	},

	/** Merge a partial update into a record you own. */
	async update<T extends SitegladeRecord = SitegladeRecord>(
		entity: string,
		id: string,
		patch: Record<string, unknown>,
	): Promise<T> {
		return bcUpdate<T>(entity, id, patch);
	},

	/** Delete a record you own. */
	async remove(entity: string, id: string): Promise<void> {
		return bcRemove(entity, id);
	},

	/**
	 * The entity's schema-DECLARED visibility ('owner' | 'tenant'), once known —
	 * the server reports it with every list response, so it is available after the
	 * first `db.list()` of that entity (undefined before). `useEntity` uses it to
	 * default shared 'tenant' entities (group chat, feeds) to live polling.
	 */
	declaredVisibility(entity: string): 'owner' | 'tenant' | undefined {
		return bcDeclaredVisibility(entity);
	},
};

// LOCKED — Siteglade BackendCore data helpers. Do not edit.
//
// The /api/v1/db/* implementation behind the locked db.* API when the site runs on
// BackendCore. Same surface + semantics as the Supabase path (owner/visibility scoping
// is enforced server-side from the verified token), so generated code is unchanged.

import { apiRequest, BackendError } from './backend-client';
import type { ListOptions, SitegladeRecord } from './db';

function qs(options: ListOptions): string {
	const p = new URLSearchParams();
	if (options.match) p.set('match', JSON.stringify(options.match));
	if (options.orderBy) p.set('orderBy', options.orderBy);
	if (options.ascending) p.set('ascending', 'true');
	if (options.limit) p.set('limit', String(options.limit));
	const s = p.toString();
	return s ? `?${s}` : '';
}

// Schema-DECLARED visibility per entity, captured from list responses. Lets the
// UI layer (useEntity) tell shared 'tenant' entities (group chat, feeds) apart
// from private 'owner' ones — e.g. to default them to live polling. Older
// servers omit the field; the cache then simply stays empty.
const declaredVisibility = new Map<string, 'owner' | 'tenant'>();

/** The entity's declared visibility, once a list response has revealed it. */
export function bcDeclaredVisibility(
	entity: string,
): 'owner' | 'tenant' | undefined {
	return declaredVisibility.get(entity);
}

export async function bcList<T extends SitegladeRecord>(
	entity: string,
	options: ListOptions,
): Promise<T[]> {
	const data = await apiRequest<{
		records: T[];
		visibility?: 'owner' | 'tenant';
	}>(`/db/${encodeURIComponent(entity)}${qs(options)}`, {}, { auth: true });
	if (data.visibility === 'owner' || data.visibility === 'tenant') {
		declaredVisibility.set(entity, data.visibility);
	}
	return data.records;
}

export async function bcGet<T extends SitegladeRecord>(
	entity: string,
	id: string,
): Promise<T | null> {
	try {
		const data = await apiRequest<{ record: T }>(
			`/db/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`,
			{},
			{ auth: true },
		);
		return data.record;
	} catch (e) {
		if (e instanceof BackendError && e.status === 404) return null;
		throw e;
	}
}

export async function bcCreate<T extends SitegladeRecord>(
	entity: string,
	values: Record<string, unknown>,
	options: { visibility?: 'owner' | 'tenant' },
): Promise<T> {
	// Send `visibility` ONLY when the caller set it explicitly. The server gives a
	// client-sent value precedence and falls back to the entity's SCHEMA-DECLARED
	// visibility when the field is absent — so defaulting to 'owner' here silently
	// downgraded every 'tenant' (shared feed / group chat) entity to private rows.
	const data = await apiRequest<{ record: T }>(
		`/db/${encodeURIComponent(entity)}`,
		{
			method: 'POST',
			body: JSON.stringify({
				data: values,
				...(options.visibility ? { visibility: options.visibility } : {}),
			}),
		},
		{ auth: true },
	);
	return data.record;
}

export async function bcUpdate<T extends SitegladeRecord>(
	entity: string,
	id: string,
	patch: Record<string, unknown>,
): Promise<T> {
	const data = await apiRequest<{ record: T }>(
		`/db/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`,
		{ method: 'PATCH', body: JSON.stringify({ data: patch }) },
		{ auth: true },
	);
	return data.record;
}

export async function bcRemove(entity: string, id: string): Promise<void> {
	await apiRequest(
		`/db/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`,
		{ method: 'DELETE' },
		{ auth: true },
	);
}

// Siteglade data — the useEntity() hook. EDITABLE scaffolding.
//
// A tiny reactive CRUD layer over your declared entities so a data feature is
// near-zero code: list + create + update + remove, with loading/error state, all
// scoped to the current user/site by the database (you never filter by owner).
//
//   const { items, create, update, remove, loading } = useEntity('todos');
//   await create({ title: 'Buy milk' });
//
// EVERY INSTANCE STAYS IN SYNC — all mounted useEntity() calls for the same
// entity share a change feed, so a create/update/remove made through ANY of them
// updates ALL of them instantly. A composer component can call create() while a
// sibling list component renders items, and the new row appears immediately —
// no refresh needed. (Still, the cleanest wiring is ONE hook instance in the
// shared parent, passing `items` down to the list and `create` to the composer.)
//
// LIVE updates from OTHER users (group chat, shared feeds, comments):
//   * Entities declared `visibility: 'tenant'` in schema.ts are LIVE BY DEFAULT —
//     the list re-fetches on an interval automatically, so messages from other
//     users appear without a reload. No option needed.
//   * Pass `live: true` (or a cadence in ms) to force it on for anything else,
//     or `live: false` to opt a tenant entity out:
//
//   const { items: messages, create } = useEntity('messages'); // tenant ⇒ live
//   useEntity('prices', { live: 2000 });                       // explicit 2s poll
//
// Polling pauses while the browser tab is hidden and catches up the moment it
// becomes visible again, so it stays cheap.
//
// `db` (src/lib/siteglade/db.ts) is the LOCKED data API — keep these calls. The
// entity name must exist in your src/lib/siteglade/schema.ts.

import { useCallback, useEffect, useRef, useState } from 'react';
import { db, type SitegladeRecord, type ListOptions } from '@/lib/siteglade/db';

/** Default live-poll cadence (ms) when `live: true` is passed without a number. */
const DEFAULT_LIVE_MS = 3000;

/**
 * How long a local mutation outranks a fetched list (ms). A poll that was already
 * in flight when you sent a message returns WITHOUT it; merging recent local
 * mutations back in stops your own message from flickering away until the next
 * poll re-includes it.
 */
const MUTATION_GRACE_MS = 15_000;

type EntityEvent =
	| { type: 'created'; record: SitegladeRecord }
	| { type: 'updated'; record: SitegladeRecord }
	| { type: 'removed'; id: string };

// Module-level change feed: every mounted useEntity() instance of the same
// entity applies every mutation, no matter which component performed it.
const entityListeners = new Map<string, Set<(event: EntityEvent) => void>>();

function onEntityEvent(
	entity: string,
	listener: (event: EntityEvent) => void,
): () => void {
	let set = entityListeners.get(entity);
	if (!set) {
		set = new Set();
		entityListeners.set(entity, set);
	}
	set.add(listener);
	return () => {
		set.delete(listener);
		if (set.size === 0) entityListeners.delete(entity);
	};
}

function emitEntityEvent(entity: string, event: EntityEvent): void {
	const set = entityListeners.get(entity);
	if (!set) return;
	for (const listener of [...set]) listener(event);
}

/** True when the record passes the instance's equality `match` filter. */
function matchesFilter(
	record: SitegladeRecord,
	match?: Record<string, string | number | boolean>,
): boolean {
	if (!match) return true;
	return Object.entries(match).every(([key, value]) => record[key] === value);
}

export interface UseEntityOptions extends ListOptions {
	/**
	 * Live polling: re-fetch on an interval so rows from OTHER users show up without
	 * a manual reload. Entities declared `visibility: 'tenant'` (group chat, shared
	 * feeds) are live BY DEFAULT; `true` forces it on for anything else, a number
	 * sets the cadence in milliseconds, `false` opts out. Polling pauses while the
	 * tab is hidden and refetches the moment it becomes visible again.
	 */
	live?: boolean | number;
}

export interface UseEntityResult<T extends SitegladeRecord> {
	items: T[];
	loading: boolean;
	error: Error | null;
	/** Re-fetch from the database (shows the loading state). */
	refresh: () => Promise<void>;
	/** Create a record and show it in every mounted list of this entity. */
	create: (values: Record<string, unknown>) => Promise<T>;
	/** Patch a record by id. */
	update: (id: string, patch: Record<string, unknown>) => Promise<T>;
	/** Delete a record by id. */
	remove: (id: string) => Promise<void>;
}

export function useEntity<T extends SitegladeRecord = SitegladeRecord>(
	entity: string,
	options: UseEntityOptions = {},
): UseEntityResult<T> {
	const [items, setItems] = useState<T[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<Error | null>(null);
	// Flipped on when the server reports the entity is schema-declared 'tenant'
	// (shared) — that makes the list live-poll by default (see liveMs below).
	const [tenantLive, setTenantLive] = useState(false);

	// Keep the latest options without forcing the callbacks to change identity on
	// every render (a fresh `{}` default would otherwise refetch in a loop).
	const optionsRef = useRef(options);
	optionsRef.current = options;

	// Recent LOCAL mutations (own or from a sibling instance via the change feed).
	// Merged over fetched lists for a grace period so an in-flight poll that
	// predates the mutation cannot clobber it — without this, your just-sent chat
	// message could blink away for one poll cycle.
	const recentCreatedRef = useRef(
		new Map<string, { record: T; until: number }>(),
	);
	const recentUpdatedRef = useRef(
		new Map<string, { record: T; until: number }>(),
	);
	const recentRemovedRef = useRef(new Map<string, number>());

	const mergeRecentMutations = useCallback((rows: T[]): T[] => {
		const now = Date.now();
		const created = recentCreatedRef.current;
		const updated = recentUpdatedRef.current;
		const removed = recentRemovedRef.current;
		for (const [id, entry] of created)
			if (entry.until <= now) created.delete(id);
		for (const [id, entry] of updated)
			if (entry.until <= now) updated.delete(id);
		for (const [id, until] of removed) if (until <= now) removed.delete(id);
		if (created.size === 0 && updated.size === 0 && removed.size === 0) {
			return rows;
		}
		let merged = rows.filter((row) => !removed.has(row.id));
		merged = merged.map((row) => {
			const recent = updated.get(row.id);
			// Keep the local version while the fetched row is older.
			return recent && String(row.updatedAt) < String(recent.record.updatedAt)
				? recent.record
				: row;
		});
		const missing = [...created.values()]
			.map((entry) => entry.record)
			.filter(
				(record) =>
					!merged.some((row) => row.id === record.id) &&
					matchesFilter(record, optionsRef.current.match),
			);
		return missing.length > 0 ? [...missing, ...merged] : merged;
	}, []);

	// `silent` skips the loading/error toggles so background polling never flickers a
	// skeleton or clobbers the list with a transient network error.
	const load = useCallback(
		async (silent: boolean) => {
			if (!silent) {
				setLoading(true);
				setError(null);
			}
			try {
				const rows = await db.list<T>(entity, optionsRef.current);
				setItems(mergeRecentMutations(rows));
				// The list response reveals the declared visibility; shared ('tenant')
				// entities go live automatically.
				if (db.declaredVisibility(entity) === 'tenant') setTenantLive(true);
			} catch (err) {
				if (!silent)
					setError(err instanceof Error ? err : new Error(String(err)));
			} finally {
				if (!silent) setLoading(false);
			}
		},
		[entity, mergeRecentMutations],
	);

	const refresh = useCallback(() => load(false), [load]);

	useEffect(() => {
		void load(false);
	}, [load]);

	// Apply mutations from ANY instance of this entity (including this one). The
	// ref keeps the subscription stable while always reading the latest options.
	const applyEventRef = useRef((event: EntityEvent) => {
		void event;
	});
	applyEventRef.current = (event: EntityEvent) => {
		const now = Date.now();
		if (event.type === 'created') {
			const record = event.record as T;
			recentCreatedRef.current.set(record.id, {
				record,
				until: now + MUTATION_GRACE_MS,
			});
			recentRemovedRef.current.delete(record.id);
			if (!matchesFilter(record, optionsRef.current.match)) return;
			setItems((prev) =>
				prev.some((row) => row.id === record.id) ? prev : [record, ...prev],
			);
		} else if (event.type === 'updated') {
			const record = event.record as T;
			recentUpdatedRef.current.set(record.id, {
				record,
				until: now + MUTATION_GRACE_MS,
			});
			const created = recentCreatedRef.current.get(record.id);
			if (created) created.record = record;
			setItems((prev) =>
				prev.map((row) => (row.id === record.id ? record : row)),
			);
		} else {
			recentRemovedRef.current.set(event.id, now + MUTATION_GRACE_MS);
			recentCreatedRef.current.delete(event.id);
			recentUpdatedRef.current.delete(event.id);
			setItems((prev) => prev.filter((row) => row.id !== event.id));
		}
	};
	useEffect(
		() => onEntityEvent(entity, (event) => applyEventRef.current(event)),
		[entity],
	);

	// Live polling. Explicit `live` wins; otherwise 'tenant' entities default on.
	// Visible-tab-only so it stays cheap; refetches immediately on resume.
	const live = options.live;
	const liveMs =
		typeof live === 'number'
			? Math.max(500, live)
			: live === true
				? DEFAULT_LIVE_MS
				: live === false
					? 0
					: tenantLive
						? DEFAULT_LIVE_MS
						: 0;
	useEffect(() => {
		if (!liveMs || typeof window === 'undefined') return;
		let timer: ReturnType<typeof setInterval> | null = null;
		const hidden = () => typeof document !== 'undefined' && document.hidden;
		const start = () => {
			if (timer) return;
			timer = setInterval(() => {
				if (!hidden()) void load(true);
			}, liveMs);
		};
		const stop = () => {
			if (timer) {
				clearInterval(timer);
				timer = null;
			}
		};
		const onVisibility = () => {
			if (hidden()) {
				stop();
			} else {
				void load(true); // catch up immediately on return to the tab
				start();
			}
		};
		start();
		if (typeof document !== 'undefined') {
			document.addEventListener('visibilitychange', onVisibility);
		}
		return () => {
			stop();
			if (typeof document !== 'undefined') {
				document.removeEventListener('visibilitychange', onVisibility);
			}
		};
	}, [liveMs, load]);

	const create = useCallback(
		async (values: Record<string, unknown>) => {
			const created = await db.create<T>(entity, values);
			// The change feed updates THIS instance and every sibling instance.
			emitEntityEvent(entity, { type: 'created', record: created });
			return created;
		},
		[entity],
	);

	const update = useCallback(
		async (id: string, patch: Record<string, unknown>) => {
			const updated = await db.update<T>(entity, id, patch);
			emitEntityEvent(entity, { type: 'updated', record: updated });
			return updated;
		},
		[entity],
	);

	const remove = useCallback(
		async (id: string) => {
			await db.remove(entity, id);
			emitEntityEvent(entity, { type: 'removed', id });
		},
		[entity],
	);

	return { items, loading, error, refresh, create, update, remove };
}

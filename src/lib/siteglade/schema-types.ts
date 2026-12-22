// Siteglade Managed Backend — dependency-free types + constants for the
// declarative data model.
//
// This module has NO runtime dependencies (no zod, no node APIs) so it can be
// shipped verbatim into a generated site alongside the agent-facing DSL
// (./schema-dsl) and type-checked there. The zod validators that actually gate
// untrusted specs live in ./schema-spec and stay platform-side only.

/** Spec format version. Bump only with a matching migration of stored specs. */
export const SCHEMA_SPEC_VERSION = 1 as const;

// ---------------------------------------------------------------------------
// Limits (abuse / footgun guards). Generous for real apps, bounded for safety.
// ---------------------------------------------------------------------------
export const SCHEMA_LIMITS = {
	maxEntities: 50,
	maxFieldsPerEntity: 60,
	maxEnumValues: 64,
	maxNameLength: 63, // Postgres identifier limit; we stay within it everywhere.
	maxLabelLength: 120,
} as const;

// ---------------------------------------------------------------------------
// Identifier rules. snake_case, starts with a letter. Used for entity + field
// names. Deliberately strict so a declared name is always a safe SQL/JSON key.
// ---------------------------------------------------------------------------
export const IDENTIFIER_RE = /^[a-z][a-z0-9_]*$/;

/**
 * Column names the platform owns on every entity. The agent may never declare a
 * field with one of these names — they are injected and enforced by the storage
 * layer, and define the isolation boundary.
 */
export const RESERVED_FIELD_NAMES: ReadonlySet<string> = new Set([
	'id',
	'tenant_id',
	'owner_id',
	'created_at',
	'updated_at',
	// Physical columns of the entity/JSON store — never user-declarable.
	'entity',
	'data',
]);

/**
 * Entity names the platform reserves for its own control-plane / auth tables, so
 * a generated app can never shadow or collide with them.
 */
export const RESERVED_ENTITY_NAMES: ReadonlySet<string> = new Set([
	'users',
	'tenants',
	'tenant',
	'app_entities',
	'tenant_entities',
	'domain_map',
	'auth',
	'storage',
	'objects',
	'schema_migrations',
]);

// ---------------------------------------------------------------------------
// Field types. A small, closed allow-list. Each maps to a JSON value shape in
// the entity store and to a native column type if/when physical tables are used.
// ---------------------------------------------------------------------------
export const FIELD_TYPES = [
	'text', // short string
	'longtext', // multi-line / large string
	'number', // floating point
	'integer', // whole number
	'boolean',
	'date', // calendar date (no time)
	'timestamp', // instant (timestamptz)
	'uuid',
	'json', // arbitrary nested JSON value
	'enum', // one of a fixed set of string values
	'reference', // id of a row in another declared entity
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

/** A field default must be a JSON scalar; no expressions, no function calls. */
export type FieldDefault = string | number | boolean | null;

export interface FieldSpec {
	name: string;
	type: FieldType;
	required: boolean;
	unique: boolean;
	default?: FieldDefault;
	/** Allowed values when `type === 'enum'`. */
	enumValues?: string[];
	/** Target entity name when `type === 'reference'`. */
	reference?: string;
	/** Human label for generated UI / typings. Never used in SQL. */
	label?: string;
}

/**
 * Row visibility within a single tenant (site). Cross-tenant access is ALWAYS
 * denied regardless of visibility — these only widen access *inside* one tenant.
 *
 *   - 'owner'  : private to the end-user who created the row (default).
 *   - 'tenant' : readable by any signed-in user of the same site; still only
 *                writable by the owner.
 *
 * There is intentionally no 'public' (anonymous read) option yet — safe
 * anonymous reads on a shared project require per-tenant anon scoping and are
 * deferred (see backend-auth-skill-plan.md §12).
 */
export const VISIBILITIES = ['owner', 'tenant'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export interface EntitySpec {
	name: string;
	label?: string;
	visibility: Visibility;
	/**
	 * Accept inserts from a signed-OUT visitor — the waitlist / contact / interest
	 * form on a public landing page, where there is no account and never will be.
	 * Writes only: it grants no read access whatsoever, and `visibility` still governs
	 * who can read the rows back. Rows created this way have NO owner (owner_id null),
	 * so nobody can later edit or delete them through the data API.
	 *
	 * Off by default. Declare it ONLY on entities whose whole purpose is collecting
	 * submissions from strangers — anyone on the internet can add rows to such an
	 * entity (rate-limited per app), exactly like any public form on the web.
	 */
	publicWrite?: boolean;
	fields: FieldSpec[];
}

export interface SchemaSpec {
	version: typeof SCHEMA_SPEC_VERSION;
	entities: EntitySpec[];
}

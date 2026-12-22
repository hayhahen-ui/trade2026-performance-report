// Siteglade Server Logic — dependency-free types + constants for the declarative
// server-action registry (the `defineServer` DSL).
//
// Like ./schema-types, this module has NO runtime dependencies (no zod, no node
// APIs) so it can be shipped verbatim into a generated site alongside the
// agent-facing DSL (./server-dsl) and type-checked there. The zod validators that
// actually gate untrusted specs live server-side in src/server/serverfn/server-spec.ts.
//
// SECURITY MODEL: the agent can only *declare* actions + webhooks. A declared
// action names a FIXED destination URL (whose host the platform allow-lists), the
// header/query slots where a `{{secret:NAME}}` is injected SERVER-SIDE, and a
// MANDATORY response-field whitelist (default-deny). There is no way to express
// arbitrary code, an arbitrary/dynamic destination, or to read a secret value.

/** Spec format version. Bump only with a matching migration of stored specs. */
export const SERVER_SPEC_VERSION = 1 as const;

// ---------------------------------------------------------------------------
// Limits (abuse / footgun guards).
// ---------------------------------------------------------------------------
export const SERVER_LIMITS = {
	maxActions: 40,
	maxSecrets: 40,
	maxWebhooks: 20,
	maxInjections: 16,
	maxResponseFields: 64,
	maxInputFields: 64,
	maxKeyLength: 64,
	maxUrlLength: 2048,
	maxTemplateLength: 512,
	// Outbound caps the runtime enforces; declarable but clamped server-side.
	maxTimeoutMs: 30_000,
	maxResponseBytes: 8 << 20,
} as const;

/** Action keys, secret names, field keys: a safe identifier. */
export const SERVER_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]*$/;
/** Secret NAMES are conventionally SCREAMING_SNAKE_CASE (e.g. STRIPE_KEY). */
export const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
/** A `{{secret:NAME}}` placeholder. NAME must match SECRET_NAME_RE. */
export const SECRET_PLACEHOLDER_RE = /\{\{\s*secret:([A-Z][A-Z0-9_]*)\s*\}\}/g;

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** Where in the request a declared secret is injected. */
export type InjectionLocation = 'header' | 'query';

/** Who may invoke an action. Default 'authenticated' (shrinks the abuse surface). */
export const ACTION_AUTH = ['authenticated', 'public'] as const;
export type ActionAuth = (typeof ACTION_AUTH)[number];

/** The shape of a value an input/response field may carry (declared, validated). */
export const FIELD_KINDS = ['string', 'number', 'boolean'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** One declared input field the caller may pass (validated before the proxy runs). */
export interface InputFieldSpec {
	name: string;
	kind: FieldKind;
	required: boolean;
}

/** One secret injected into a header or query slot via a `{{secret:NAME}}` template. */
export interface InjectionSpec {
	in: InjectionLocation;
	/** Header name or query-param name. */
	key: string;
	/** A template that MUST contain exactly one `{{secret:NAME}}` and no literal key. */
	template: string;
}

/** A declared server action (a hidden-credential proxy to a fixed upstream URL). */
export interface ActionSpec {
	key: string;
	method: HttpMethod;
	/** FIXED upstream URL. May contain `{{input:field}}` path/query placeholders only. */
	url: string;
	/** The host (lowercased) of `url`; derived + stored for the allow-list check. */
	host: string;
	auth: ActionAuth;
	/** Secret injections (server-side only — never visible to the client). */
	inject: InjectionSpec[];
	/** Validated caller inputs. */
	input: InputFieldSpec[];
	/**
	 * MANDATORY response-field whitelist (default-deny). Only these top-level fields
	 * of the upstream JSON response are returned to the site. Empty = return nothing
	 * but the HTTP status (still a valid "fire-and-forget" action).
	 */
	returns: string[];
	/** Optional static headers/body forwarded verbatim (no secrets allowed here). */
	forwardHeaders?: Record<string, string>;
	/** Hard outbound timeout (ms), clamped to SERVER_LIMITS.maxTimeoutMs. */
	timeoutMs?: number;
}

/** A declared inbound webhook (HMAC-verified, drops a row into the tenant's data). */
export interface WebhookSpec {
	key: string;
	/** Which secret holds the HMAC signing key (a declared secret NAME). */
	secret: string;
	/** Header carrying the HMAC signature (e.g. 'stripe-signature', 'x-hub-signature-256'). */
	signatureHeader: string;
	/** HMAC digest algorithm. */
	algorithm: 'sha256' | 'sha1';
	/** Signature encoding the provider uses. */
	encoding: 'hex' | 'base64';
	/** The app_entities `entity` name the verified payload is written into. */
	entity: string;
}

/** The full, validated server-logic spec produced by `defineServer`. */
export interface ServerSpec {
	version: typeof SERVER_SPEC_VERSION;
	/** Required secret NAMES (the owner sets the values; the agent only declares). */
	secrets: string[];
	actions: ActionSpec[];
	webhooks: WebhookSpec[];
}

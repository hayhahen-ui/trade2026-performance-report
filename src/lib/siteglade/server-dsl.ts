// Siteglade Server Logic — agent-facing DSL for declaring server actions.
//
// This is the ONLY surface a generated site uses to describe SERVER-SIDE logic:
// calling a third-party API with a HIDDEN secret, receiving a webhook, and
// validating input — WITHOUT shipping any secret to the browser and WITHOUT any
// arbitrary server code. A site declares it in a single file:
//
//   // src/lib/siteglade/server.ts
//   import { defineServer, action, webhook } from './server-dsl';
//
//   export default defineServer({
//     secrets: ['STRIPE_KEY'],
//     actions: {
//       createCharge: action({
//         method: 'POST',
//         url: 'https://api.stripe.com/v1/charges',
//         inject: { header: { Authorization: 'Bearer {{secret:STRIPE_KEY}}' } },
//         input: { amount: 'number', currency: 'string' },
//         returns: ['id', 'status'],   // MANDATORY whitelist: only these come back
//         auth: 'authenticated',       // default; 'public' opts out of sign-in
//       }),
//     },
//     webhooks: {
//       stripeEvents: webhook({
//         secret: 'STRIPE_WEBHOOK_SECRET',
//         signatureHeader: 'stripe-signature',
//         entity: 'payment_events',
//       }),
//     },
//   });
//
// The platform reads this file, evaluates the default export to a plain
// `ServerSpec`, validates it with the zod gate in src/server/serverfn/server-spec.ts,
// and syncs it into the tenant's server-action registry. The DSL itself has NO
// runtime dependencies (only type imports), so this file + ./server-types ship
// verbatim into a generated site and type-check there.
//
// HARD RULES the DSL enforces by SHAPE (and the server re-enforces):
//   * A secret is referenced ONLY by name via `{{secret:NAME}}` — never a value.
//   * `returns` is REQUIRED and default-deny: anything not listed is dropped.
//   * `url` is a FIXED literal; the caller can never choose the destination.
//   * The site never sees a secret value; it calls `callServerAction(key, input)`.

import {
	SERVER_SPEC_VERSION,
	type ActionAuth,
	type ActionSpec,
	type FieldKind,
	type HttpMethod,
	type InjectionSpec,
	type InputFieldSpec,
	type ServerSpec,
	type WebhookSpec,
} from './server-types';

/** Caller-input declaration: a map of field name -> kind, optionally required. */
export type InputDecl = Record<string, FieldKind | { kind: FieldKind; required?: boolean }>;

/** Secret-injection declaration: header/query name -> template with {{secret:NAME}}. */
export interface InjectDecl {
	header?: Record<string, string>;
	query?: Record<string, string>;
}

export interface ActionInput {
	method: HttpMethod;
	url: string;
	inject?: InjectDecl;
	input?: InputDecl;
	/** MANDATORY response-field whitelist. Use [] to return only the HTTP status. */
	returns: string[];
	auth?: ActionAuth;
	forwardHeaders?: Record<string, string>;
	timeoutMs?: number;
}

function buildInput(decl: InputDecl | undefined): InputFieldSpec[] {
	if (!decl) return [];
	return Object.entries(decl).map(([name, v]) => {
		if (typeof v === 'string') return { name, kind: v, required: false };
		return { name, kind: v.kind, required: Boolean(v.required) };
	});
}

function buildInjections(decl: InjectDecl | undefined): InjectionSpec[] {
	if (!decl) return [];
	const out: InjectionSpec[] = [];
	for (const [key, template] of Object.entries(decl.header ?? {})) {
		out.push({ in: 'header', key, template });
	}
	for (const [key, template] of Object.entries(decl.query ?? {})) {
		out.push({ in: 'query', key, template });
	}
	return out;
}

function hostOf(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return '';
	}
}

/**
 * Declare a server action — a hidden-credential proxy to a FIXED upstream URL.
 * The `key` is assigned by `defineServer` from the object key.
 */
export function action(input: ActionInput): Omit<ActionSpec, 'key'> {
	return {
		method: input.method,
		url: input.url,
		host: hostOf(input.url),
		auth: input.auth ?? 'authenticated',
		inject: buildInjections(input.inject),
		input: buildInput(input.input),
		returns: [...input.returns],
		...(input.forwardHeaders ? { forwardHeaders: { ...input.forwardHeaders } } : {}),
		...(input.timeoutMs != null ? { timeoutMs: input.timeoutMs } : {}),
	};
}

export interface WebhookDecl {
	secret: string;
	signatureHeader: string;
	entity: string;
	algorithm?: 'sha256' | 'sha1';
	encoding?: 'hex' | 'base64';
}

/** Declare an inbound webhook (HMAC-verified → writes a row into your data). */
export function webhook(decl: WebhookDecl): Omit<WebhookSpec, 'key'> {
	return {
		secret: decl.secret,
		signatureHeader: decl.signatureHeader,
		entity: decl.entity,
		algorithm: decl.algorithm ?? 'sha256',
		encoding: decl.encoding ?? 'hex',
	};
}

export interface ServerDecl {
	secrets?: string[];
	actions?: Record<string, Omit<ActionSpec, 'key'>>;
	webhooks?: Record<string, Omit<WebhookSpec, 'key'>>;
}

/**
 * Declare the full server-logic model for a site. Returns a plain, serializable
 * `ServerSpec` (validated server-side by server-spec.ts). The keys of `actions`
 * become the action keys the site calls via `callServerAction(key, input)`.
 */
export function defineServer(decl: ServerDecl): ServerSpec {
	const actions: ActionSpec[] = Object.entries(decl.actions ?? {}).map(
		([key, spec]) => ({ key, ...spec }),
	);
	const webhooks: WebhookSpec[] = Object.entries(decl.webhooks ?? {}).map(
		([key, spec]) => ({ key, ...spec }),
	);
	return {
		version: SERVER_SPEC_VERSION,
		secrets: [...(decl.secrets ?? [])],
		actions,
		webhooks,
	};
}

export type { ServerSpec } from './server-types';

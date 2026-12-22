// Siteglade Transactional Email — dependency-free types + constants for the
// declarative email model.
//
// This module has NO runtime dependencies (no zod, no node APIs) so it can be
// shipped verbatim into a generated site alongside the agent-facing DSL
// (./email-dsl) and type-checked there. The zod validators that actually gate an
// untrusted spec live in ./email-spec and stay platform-side only.
//
// It is the email analogue of ./schema-types: the agent DECLARES named templates
// + triggers; the platform validates, registers, and renders them server-side.

/** Spec format version. Bump only with a matching migration of stored specs. */
export const EMAIL_SPEC_VERSION = 1 as const;

// ---------------------------------------------------------------------------
// Limits (abuse / footgun guards). Generous for real apps, bounded for safety.
// ---------------------------------------------------------------------------
export const EMAIL_LIMITS = {
	maxTemplates: 50,
	maxTriggers: 100,
	maxCampaigns: 50,
	maxParamsPerTemplate: 40,
	maxNameLength: 63,
	maxSubjectLength: 200,
	maxLabelLength: 120,
	/** Bound on a relative campaign offset (`afterDays`) — ~3 years. */
	maxCampaignAfterDays: 1095,
	/** A footer note / legal small-print cap. */
	maxFooterNoteLength: 400,
	/** A CSS font-family stack cap. */
	maxFontFamilyLength: 200,
	/** A single CSS color token cap. */
	maxColorLength: 64,
} as const;

// ---------------------------------------------------------------------------
// Identifier rules. snake_case, starts with a letter. Used for template names
// and param names. Deliberately strict so a declared name is always a safe key.
// ---------------------------------------------------------------------------
export const EMAIL_IDENTIFIER_RE = /^[a-z][a-z0-9_]*$/;

/**
 * Template names the platform reserves for the AUTH SYSTEM subset. The agent may
 * never declare a user template with one of these names — they are rendered by
 * the platform's own system templates (recovery/signup/magiclink) and fired by
 * the locked auth.ts re-route, never by app code.
 */
export const RESERVED_TEMPLATE_NAMES: ReadonlySet<string> = new Set([
	'auth_recovery',
	'auth_signup',
	'auth_magiclink',
	'auth',
	'system',
]);

// ---------------------------------------------------------------------------
// Param types. A small, closed allow-list. Each maps to a JSON value the agent's
// render function receives as a typed param. Brand is injected separately and is
// never a declared param.
// ---------------------------------------------------------------------------
export const PARAM_TYPES = [
	'string',
	'number',
	'boolean',
	'url', // validated as an absolute http(s) URL before render
	'date', // ISO-8601 string
] as const;

export type ParamType = (typeof PARAM_TYPES)[number];

export interface ParamSpec {
	name: string;
	type: ParamType;
	required: boolean;
	/** Human label for the agent preview UI / typings. Never used in send logic. */
	label?: string;
}

/**
 * The three trigger kinds. Each binds a declared template to an event:
 *   - 'call'      : the app explicitly calls email.send('template', {...}) from
 *                   its own code (e.g. a form handler). No server dependency.
 *   - 'db.create' : fired server-side when a row of `entity` is created. Durable
 *                   (cannot be skipped by a malicious client); requires the data
 *                   plane fire mechanism to be wired (see design risk #3).
 *   - 'schedule'  : fired on a cron schedule (server-run digests).
 */
export const TRIGGER_KINDS = ['call', 'db.create', 'schedule'] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export interface TriggerSpec {
	/** Unique trigger name (snake_case). */
	name: string;
	kind: TriggerKind;
	/** The declared template this trigger sends. */
	template: string;
	/** Required when kind === 'db.create': the entity whose creation fires it. */
	entity?: string;
	/** Required when kind === 'schedule': a 5-field cron expression. */
	schedule?: string;
}

/**
 * The serializable form of one declared template. The agent's pure HTML render
 * function is NOT serialized (it is evaluated in a sandbox to produce preview /
 * send HTML); the registry stores the subject template, param schema, and a
 * stable content hash so the server can authorize + render a registered send.
 */
export interface TemplateSpec {
	name: string;
	subject: string;
	label?: string;
	params: ParamSpec[];
}

export interface EmailSpec {
	version: typeof EMAIL_SPEC_VERSION;
	/** The website-matched brand/design tokens, when declared. */
	brand?: EmailBrand;
	templates: TemplateSpec[];
	triggers: TriggerSpec[];
	/** One-shot broadcast campaigns, when declared. */
	campaigns: CampaignSpec[];
}

/**
 * The runtime shape the DSL produces (templates carry their live render fn). The
 * sandbox evaluates this; ./email-spec validates the serializable projection.
 */
export interface EmailRenderContext {
	/** The validated, typed params the caller supplied. */
	params: Record<string, unknown>;
	/** Server-derived brand (name/logo/site URL + design tokens). Injected; never client input. */
	brand: EmailBrand;
	/**
	 * The recipient's address + optional captured name, injected by the platform at
	 * send time (handy for personalization, e.g. "Hi {recipient.name}"). Never a
	 * declared param. Absent for the agent preview path (sample render).
	 */
	recipient?: { email: string; name?: string };
	/**
	 * A one-click unsubscribe URL the platform injects for broadcast/notification
	 * sends so a campaign template can place the link in its own body. The outer
	 * shell also adds it to the footer automatically. Absent for transactional sends.
	 */
	unsubscribeUrl?: string;
}

/**
 * Design tokens that make an email match the website it belongs to. ALL optional —
 * the outer shell falls back to neutral defaults for anything unset, so an email is
 * always renderable. CSS color strings (hex / rgb / hsl). The agent copies these
 * from the site it just built (see the transactional-email skill). Used by the
 * outer brand shell, the auth/confirmation system emails, AND available to the
 * agent's own render fn via `brand.colors` / `brand.fontFamily`.
 */
export interface EmailBrandColors {
	/** Primary accent — button background, links, headings accent. */
	primary?: string;
	/** Text/!icon color that sits ON the primary color (button label). */
	primaryText?: string;
	/** Page background around the email card. */
	background?: string;
	/** The email card surface. */
	surface?: string;
	/** Body text color. */
	text?: string;
	/** Secondary / muted text (footer, captions). */
	muted?: string;
	/** Hairline border / divider color. */
	border?: string;
}

export interface EmailBrand {
	/** Display name, e.g. the site title. Falls back to "Siteglade". */
	name: string;
	/** Absolute logo URL, when known. */
	logoUrl?: string;
	/** The site's public origin, when known (for links / unsubscribe). */
	siteUrl?: string;
	/** Design-token color palette pulled from the website. All optional. */
	colors?: EmailBrandColors;
	/** CSS font-family stack matching the site, e.g. `"Inter, system-ui, sans-serif"`. */
	fontFamily?: string;
	/** Corner radius (px) for buttons + the card, matching the site. Default 12. */
	borderRadius?: number;
	/** Small print under the footer (legal name / address), HTML-escaped on render. */
	footerNote?: string;
	/**
	 * Where a customer's reply goes, e.g. the contact address shown on the site
	 * (`'kontakt@baeckerei-mueller.de'`). Emails are sent from a platform address
	 * nobody reads, so leave this out only if replies may go to the owner's own
	 * Siteglade account email — that is the fallback.
	 */
	replyTo?: string;
}

// ---------------------------------------------------------------------------
// Campaigns (one-shot broadcasts). A campaign sends ONE declared template to the
// site's platform-managed subscriber list (email.subscribe), once, at a computed
// time. This is the "when the product goes live in 10 days, email everyone who
// signed up" primitive — distinct from `schedule` triggers (recurring, single
// global digest recipient). Consent-gated + unsubscribe-aware by construction.
// ---------------------------------------------------------------------------
export const CAMPAIGN_STATUSES = [
	'pending', // registered, run_at not yet reached
	'sending', // claimed by the scheduler, send in progress
	'sent', // all recipients processed
	'canceled', // removed from the declaration before it fired
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

/**
 * When a campaign should fire. EXACTLY ONE of:
 *   - `at`        : an absolute ISO-8601 UTC instant (e.g. '2026-07-01T09:00:00Z').
 *   - `afterDays` : N days after the campaign is first registered (deploy time).
 *                   The "in 10 days" relative form; resolved to a concrete run_at
 *                   at ingest using the DB clock.
 */
export interface CampaignWhenAt {
	at: string;
}
export interface CampaignWhenAfterDays {
	afterDays: number;
}
export type CampaignWhen = CampaignWhenAt | CampaignWhenAfterDays;

export interface CampaignSpec {
	/** Unique campaign name (snake_case). */
	name: string;
	/** The declared template this campaign broadcasts. */
	template: string;
	/** Fixed param values for the template (same for every recipient). */
	params?: Record<string, unknown>;
	/** When to fire (absolute instant or relative offset). */
	when: CampaignWhen;
	/**
	 * Broadcasts require verified marketing consent. Omitted or true enables the
	 * required check; false is rejected and cannot bypass address confirmation.
	 */
	requireConsent?: boolean;
}

/** A template definition as produced by the DSL (render fn kept live). */
export interface DefinedTemplate {
	subject: string;
	label?: string;
	params: ParamSpec[];
	/** Pure render: declared params + injected brand → inner HTML body. */
	render: (ctx: EmailRenderContext) => string;
}

/** The DSL's default export: the live, in-memory email model. */
export interface DefinedEmails {
	version: typeof EMAIL_SPEC_VERSION;
	/** Website-matched brand/design tokens injected into every render. */
	brand?: EmailBrand;
	templates: Record<string, DefinedTemplate>;
	triggers: TriggerSpec[];
	/** One-shot broadcast campaigns (e.g. a launch announcement). */
	campaigns: CampaignSpec[];
}

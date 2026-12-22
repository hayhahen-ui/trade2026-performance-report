// Siteglade Transactional Email — agent-facing email DSL.
//
// This is the surface a generated site uses to DECLARE its transactional emails.
// A site declares its emails in a single file, e.g.:
//
//   // src/lib/siteglade/email.ts
//   import { defineEmails, template, param, onCreate, onCall, onSchedule } from './email-dsl';
//
//   export default defineEmails({
//     templates: {
//       order_confirmation: template({
//         subject: 'Your order is confirmed',
//         params: { orderId: param.string().required(), total: param.number().required() },
//         render: ({ params, brand }) => `
//           <h1>Thanks for your order!</h1>
//           <p>Order ${params.orderId} for ${params.total} is confirmed.</p>
//           <p>— ${brand.name}</p>
//         `,
//       }),
//     },
//     triggers: [
//       onCreate('orders', 'order_confirmation'),
//       onSchedule('0 8 * * *', 'daily_digest'),
//     ],
//   });
//
// The platform reads this file, evaluates the default export to a `DefinedEmails`
// object, validates its serializable projection with the zod gate in ./email-spec,
// and registers it before any send is authorized. The DSL has NO runtime deps
// (only type imports), so this file + ./email-types ship verbatim into a site and
// type-check there.
//
// What the DSL deliberately CANNOT do: import a mail SDK, hold a provider key,
// send raw HTML over the wire, or send a template that was not declared here.
// The brand (name/logo/site URL) is INJECTED by the server at render time; it is
// never a declared param and never client-controlled.

import {
	EMAIL_SPEC_VERSION,
	type CampaignSpec,
	type CampaignWhen,
	type DefinedEmails,
	type DefinedTemplate,
	type EmailBrand,
	type EmailRenderContext,
	type ParamSpec,
	type ParamType,
	type TriggerSpec,
} from './email-types';

/** A chainable builder for a single template param. */
export class ParamBuilder {
	/** @internal */ readonly _type: ParamType;
	private _required = false;
	private _label?: string;

	constructor(type: ParamType) {
		this._type = type;
	}

	/** Mark the param as required (must be present when sending). */
	required(): this {
		this._required = true;
		return this;
	}

	/** Mark the param as optional (the default). */
	optional(): this {
		this._required = false;
		return this;
	}

	/** Set a human-friendly label (used for the preview UI / typings only). */
	label(text: string): this {
		this._label = text;
		return this;
	}

	/** @internal Build the serializable param spec. Called by `template()`. */
	__build(name: string): ParamSpec {
		const spec: ParamSpec = {
			name,
			type: this._type,
			required: this._required,
		};
		if (this._label) spec.label = this._label;
		return spec;
	}
}

/** Param factories. One per supported type. */
export const param = {
	/** A short string value. */
	string(): ParamBuilder {
		return new ParamBuilder('string');
	},
	/** A number value. */
	number(): ParamBuilder {
		return new ParamBuilder('number');
	},
	/** A boolean value. */
	boolean(): ParamBuilder {
		return new ParamBuilder('boolean');
	},
	/** An absolute http(s) URL (validated before render). */
	url(): ParamBuilder {
		return new ParamBuilder('url');
	},
	/** An ISO-8601 date string. */
	date(): ParamBuilder {
		return new ParamBuilder('date');
	},
};

export interface TemplateOptions {
	/** The email subject line. Plain text; brand may be appended server-side. */
	subject: string;
	/** Declared params your render function receives, by name. */
	params?: Record<string, ParamBuilder>;
	/** Human-friendly label for the preview UI / typings. */
	label?: string;
	/**
	 * Pure render function: receives your typed params + the server-injected brand
	 * and returns the inner HTML body. The platform wraps it in a safe outer shell
	 * (brand header/logo/footer + List-Unsubscribe). Keep it pure — no fetch, no
	 * imports, no Date.now(); the same input must always produce the same HTML.
	 */
	render: (ctx: EmailRenderContext) => string;
}

/** Declare a single named email template. */
export function template(opts: TemplateOptions): DefinedTemplate {
	const params: ParamSpec[] = Object.entries(opts.params ?? {}).map(
		([name, builder]) => builder.__build(name),
	);
	const defined: DefinedTemplate = {
		subject: opts.subject,
		params,
		render: opts.render,
	};
	if (opts.label) defined.label = opts.label;
	return defined;
}

/** A trigger that fires when a row of `entity` is created (server-side, durable). */
export function onCreate(entity: string, templateName: string): TriggerSpec {
	return {
		name: `on_create_${entity}_${templateName}`,
		kind: 'db.create',
		entity,
		template: templateName,
	};
}

/**
 * A trigger you fire yourself from app code via `email.send(template, params)`.
 * Declaring it makes the template name an allowed `call` target (the allow-list).
 */
export function onCall(templateName: string): TriggerSpec {
	return {
		name: `on_call_${templateName}`,
		kind: 'call',
		template: templateName,
	};
}

/** A trigger that fires on a cron schedule (5-field cron, server-run). */
export function onSchedule(cron: string, templateName: string): TriggerSpec {
	return {
		name: `on_schedule_${templateName}`,
		kind: 'schedule',
		schedule: cron,
		template: templateName,
	};
}

export interface BroadcastOptions {
	/**
	 * When to send. EXACTLY ONE of `at` (absolute ISO-8601 UTC instant, e.g.
	 * '2026-07-01T09:00:00Z') or `afterDays` (N days after this deploy — the
	 * "in 10 days" form).
	 */
	when: CampaignWhen;
	/** Fixed param values for the template (same for every recipient). */
	params?: Record<string, unknown>;
	/** Only mail subscribers who gave marketing consent (default true). */
	requireConsent?: boolean;
	/** Optional explicit name; defaults to `broadcast_<template>`. */
	name?: string;
}

/**
 * Declare a ONE-SHOT broadcast of a template to every (consented) subscriber
 * captured via `email.subscribe(...)`. Fires once at the chosen time. This is the
 * "when the product launches in 10 days, email everyone who signed up" primitive:
 *
 *   broadcast('launch_announcement', { when: { afterDays: 10 } })
 *   broadcast('launch_announcement', { when: { at: '2026-07-01T09:00:00Z' }, params: { url: 'https://…' } })
 */
export function broadcast(
	templateName: string,
	opts: BroadcastOptions,
): CampaignSpec {
	const spec: CampaignSpec = {
		name: opts.name ?? `broadcast_${templateName}`,
		template: templateName,
		when: opts.when,
		requireConsent: opts.requireConsent ?? true,
	};
	if (opts.params) spec.params = opts.params;
	return spec;
}

export interface DefineEmailsInput {
	/**
	 * The brand / design tokens that make every email match the website. Copy the
	 * site's real colors, font stack, logo and public URL here — the platform injects
	 * them into EVERY email (your templates, the launch broadcast, AND the sign-up
	 * confirmation email). MANDATORY in practice: an email that doesn't match the site
	 * looks like spam. See the transactional-email skill.
	 */
	brand?: EmailBrand;
	/** Named templates, keyed by template name. */
	templates: Record<string, DefinedTemplate>;
	/** Triggers binding templates to events. Optional (call-only sites need none). */
	triggers?: TriggerSpec[];
	/** One-shot broadcast campaigns (e.g. a launch announcement). Optional. */
	campaigns?: CampaignSpec[];
}

/**
 * Declare the full transactional-email model for a site. Returns a plain
 * `DefinedEmails` object (validated server-side by ./email-spec). Template names
 * are taken from the keys of `templates`.
 */
export function defineEmails(input: DefineEmailsInput): DefinedEmails {
	const defined: DefinedEmails = {
		version: EMAIL_SPEC_VERSION,
		templates: input.templates,
		triggers: input.triggers ?? [],
		campaigns: input.campaigns ?? [],
	};
	if (input.brand) defined.brand = input.brand;
	return defined;
}

export type {
	CampaignSpec,
	CampaignWhen,
	DefinedEmails,
	DefinedTemplate,
	EmailBrand,
	EmailBrandColors,
	EmailRenderContext,
	TriggerSpec,
} from './email-types';

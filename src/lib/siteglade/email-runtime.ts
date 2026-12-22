// LOCKED — Siteglade managed transactional email runtime. Do not edit.
//
// This is the platform-owned SENDER. You DECLARE your templates + triggers in
// src/lib/siteglade/email.ts (defineEmails — the one writable email file) and import
// THIS helper to send them. It holds NO provider key and renders NO HTML: it
// just POSTs `{ template, params, to }` (plus this site's baked, unguessable
// site_key) to the Siteglade server, which is the only holder of the mail key. The
// server authorizes the send ONLY against a template you actually declared, renders
// it server-side with your site's brand, rate-limits + dedupes it, and sends it.
//
//   * You can ONLY send a template you declared in email.ts — never raw HTML, never
//     another site's template. That is the anti-abuse guarantee.
//   * From / branding are derived server-side from this site's key, so you can't
//     spoof another site, and you never configure SMTP, a domain, or a key.
//   * Safe to call from anywhere in your app (a form handler, a button click). It
//     no-ops gracefully when the backend isn't configured.
//
// Usage:
//   import { email } from '@/lib/siteglade/email-runtime';
//   await email.send('order_confirmation', { orderId: '123', total: 49 }, { to: customerEmail });

import { sitegladeSiteKey, sitegladeAuthUrl } from './env';

/** Derive the email API base from the baked auth-gateway URL (same origin). */
function emailBaseUrl(): string | undefined {
	const authUrl = sitegladeAuthUrl(); // e.g. https://host/api/site-auth
	if (!authUrl) return undefined;
	try {
		const u = new URL(authUrl);
		return `${u.origin}/api/site-email`;
	} catch {
		// Fall back to a relative path so a same-origin deploy still works.
		return '/api/site-email';
	}
}

export interface SendOptions {
	/** The recipient address. Required to send to a specific person. */
	to: string;
	/**
	 * Optional idempotency key so a retried call (double-click, retry) sends once.
	 * The server namespaces it per site, so any string unique to this action works.
	 */
	idempotencyKey?: string;
}

export interface SendResult {
	/** 'sent' when delivered, 'skipped' when email sending is not configured yet. */
	status: 'sent' | 'skipped' | 'queued' | 'fallback';
}

export interface SubscribeOptions {
	/** The subscriber's name, if you captured it (used for personalization). */
	name?: string;
	/**
	 * Whether the visitor requested marketing emails. Only explicit true starts
	 * address confirmation; broadcasts require the completed confirmation flow.
	 */
	consent?: boolean;
	/** A free-form tag for where the signup came from (e.g. 'product_interest'). */
	source?: string;
}

export interface SubscribeResult {
	/** Pending confirmation is not an active marketing subscription. */
	status: 'stored' | 'pending_confirmation' | 'subscribed' | 'skipped';
}

export interface ScheduleOptions {
	/** The recipient address. */
	to: string;
	/** Delay before sending — combine as needed (e.g. afterMinutes: 20). */
	afterMinutes?: number;
	afterHours?: number;
	afterDays?: number;
	/** Or an absolute ISO-8601 time instead of a relative delay. */
	at?: string;
	/** Optional dedupe key so a double-submit schedules the email once. */
	idempotencyKey?: string;
}

export interface ScheduleResult {
	/** 'scheduled' when queued, 'skipped' when the backend isn't configured. */
	status: 'scheduled' | 'skipped';
}

async function post(path: string, body: unknown): Promise<Response | null> {
	const base = emailBaseUrl();
	const siteKey = sitegladeSiteKey();
	if (!base || !siteKey) return null; // backend not configured → no-op
	try {
		return await fetch(`${base}${path}`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'X-Siteglade-Site': siteKey,
			},
			body: JSON.stringify(body),
		});
	} catch {
		return null;
	}
}

export const email = {
	/**
	 * Send one of your DECLARED templates. `template` must match a name from your
	 * email.ts; `params` are the typed params that template declares; `opts.to` is
	 * the recipient. Returns the send status; never throws on a transport hiccup
	 * (it degrades to a no-op so a failed email never breaks your UI flow).
	 */
	async send(
		template: string,
		params: Record<string, unknown>,
		opts: SendOptions,
	): Promise<SendResult> {
		const res = await post('/send', {
			template,
			params,
			to: opts.to,
			idempotencyKey: opts.idempotencyKey,
		});
		if (!res) return { status: 'skipped' };
		if (!res.ok) {
			let message = `Email send failed (HTTP ${res.status}).`;
			try {
				const json = (await res.json()) as { error?: { message?: string } };
				if (json?.error?.message) message = json.error.message;
			} catch {
				/* keep the status-based message */
			}
			throw new Error(message);
		}
		try {
			const json = (await res.json()) as {
				data?: { status?: SendResult['status'] };
			};
			return { status: json?.data?.status ?? 'sent' };
		} catch {
			return { status: 'sent' };
		}
	},

	/**
	 * Add someone to this site's subscriber list (e.g. when they submit an interest
	 * form). Pass the marketing `consent` from your opt-in checkbox. Idempotent — a
	 * repeat email just updates the row. Pair it with a `broadcast(...)` campaign in
	 * email.ts to email everyone who signed up when your product launches. Never
	 * throws; degrades to a no-op when the backend isn't configured.
	 *
	 *   await email.subscribe(visitorEmail, { consent: agreed, source: 'product_interest' });
	 */
	async subscribe(
		emailAddress: string,
		opts: SubscribeOptions = {},
	): Promise<SubscribeResult> {
		const res = await post('/subscribe', {
			email: emailAddress,
			name: opts.name,
			consent: opts.consent === true,
			source: opts.source,
		});
		if (!res || !res.ok) return { status: 'skipped' };
		try {
			const json = (await res.json()) as { data?: { status?: string } };
			const status = json?.data?.status;
			return {
				status:
					status === 'pending_confirmation' ||
					status === 'stored' ||
					status === 'subscribed'
						? status
						: 'skipped',
			};
		} catch {
			return { status: 'skipped' };
		}
	},

	/**
	 * Schedule ONE of your declared templates to send LATER to a recipient — the
	 * "X minutes/hours/days after they signed up" autoresponder. Use it for a
	 * follow-up email (e.g. secret details 20 minutes after someone leaves their
	 * address). The template must be declared in email.ts (with an onCall trigger).
	 * Never throws; degrades to a no-op when the backend isn't configured.
	 *
	 *   await email.schedule('secret_details', { product: 'iPhone' }, { to, afterMinutes: 20 });
	 */
	async schedule(
		template: string,
		params: Record<string, unknown>,
		opts: ScheduleOptions,
	): Promise<ScheduleResult> {
		const res = await post('/schedule', {
			template,
			params,
			to: opts.to,
			afterMinutes: opts.afterMinutes,
			afterHours: opts.afterHours,
			afterDays: opts.afterDays,
			at: opts.at,
			idempotencyKey: opts.idempotencyKey,
		});
		if (!res || !res.ok) return { status: 'skipped' };
		try {
			const json = (await res.json()) as { data?: { status?: string } };
			return {
				status: json?.data?.status === 'scheduled' ? 'scheduled' : 'skipped',
			};
		} catch {
			return { status: 'scheduled' };
		}
	},

	/**
	 * Internal: used by the locked auth.ts to route reset/confirm/magic emails
	 * through the branded server engine. `kind` is 'recovery' | 'signup' |
	 * 'magiclink'. Always resolves (generic success, no user-enumeration); a
	 * 'fallback' status tells auth.ts to let GoTrue send its own email instead.
	 */
	async sendAuth(
		kind: 'recovery' | 'signup' | 'magiclink',
		args: { email: string; redirectTo?: string },
	): Promise<SendResult> {
		const res = await post(`/auth/${kind}`, {
			email: args.email,
			redirectTo: args.redirectTo,
		});
		if (!res || !res.ok) return { status: 'fallback' };
		try {
			const json = (await res.json()) as {
				data?: { status?: SendResult['status'] };
			};
			return { status: json?.data?.status ?? 'queued' };
		} catch {
			return { status: 'queued' };
		}
	},
};

// Siteglade auth — Cloudflare Turnstile CAPTCHA widget.
//
// The Siteglade auth gateway requires a CAPTCHA token after several failed
// sign-in attempts (it returns captchaRequired). This widget loads Turnstile on
// demand and hands back a token so the login/signup form can recover — without
// it, a locked-out user could never sign in again. It renders NOTHING unless a
// Turnstile site key is configured (getCaptchaSiteKey), so sites that don't use
// CAPTCHA pay no cost.
//
// EDITABLE scaffolding. You normally never touch this; the auth form mounts it
// automatically when the gateway asks for a token.

import { useEffect, useRef } from 'react';
import { getCaptchaSiteKey } from '@/lib/siteglade/auth';

declare global {
	interface Window {
		turnstile?: {
			render: (
				el: HTMLElement,
				opts: {
					sitekey: string;
					callback: (token: string) => void;
					'error-callback'?: () => void;
					'expired-callback'?: () => void;
					theme?: 'auto' | 'light' | 'dark';
				},
			) => string;
			remove: (id: string) => void;
			reset: (id?: string) => void;
		};
	}
}

const SCRIPT_SRC =
	'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
	if (typeof window === 'undefined') return Promise.resolve();
	if (window.turnstile) return Promise.resolve();
	if (scriptPromise) return scriptPromise;
	scriptPromise = new Promise<void>((resolve, reject) => {
		const existing = document.querySelector<HTMLScriptElement>(
			`script[src="${SCRIPT_SRC}"]`,
		);
		if (existing) {
			existing.addEventListener('load', () => resolve());
			existing.addEventListener('error', () => reject(new Error('turnstile')));
			return;
		}
		const script = document.createElement('script');
		script.src = SCRIPT_SRC;
		script.async = true;
		script.defer = true;
		script.onload = () => resolve();
		script.onerror = () => reject(new Error('turnstile failed to load'));
		document.head.appendChild(script);
	});
	return scriptPromise;
}

export interface TurnstileProps {
	/** Called with a fresh token once the user solves the challenge. */
	onToken: (token: string) => void;
	theme?: 'auto' | 'light' | 'dark';
}

export function Turnstile({ onToken, theme = 'auto' }: TurnstileProps) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const widgetIdRef = useRef<string | null>(null);
	const siteKey = getCaptchaSiteKey();

	useEffect(() => {
		if (!siteKey || !containerRef.current) return;
		let cancelled = false;
		const container = containerRef.current;
		loadTurnstileScript()
			.then(() => {
				if (cancelled || !window.turnstile || !container) return;
				widgetIdRef.current = window.turnstile.render(container, {
					sitekey: siteKey,
					theme,
					callback: (token: string) => onToken(token),
				});
			})
			.catch(() => {
				/* network/script failure — the gateway error stays visible */
			});
		return () => {
			cancelled = true;
			if (widgetIdRef.current && window.turnstile) {
				try {
					window.turnstile.remove(widgetIdRef.current);
				} catch {
					/* widget already gone */
				}
			}
		};
	}, [siteKey, theme, onToken]);

	if (!siteKey) return null;
	return <div className="sg-auth__captcha" ref={containerRef} />;
}

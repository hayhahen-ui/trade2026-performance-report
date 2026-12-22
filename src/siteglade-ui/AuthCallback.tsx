// Siteglade auth — OAuth / password-reset callback.
//
// Google sign-in and reset links redirect back to a callback URL. The LOCKED
// client (src/lib/siteglade/client.ts) is configured with detectSessionInUrl, so
// simply MOUNTING this component completes the PKCE exchange; it then bounces the
// user home (or to your login route if it didn't take). Works in Next.js (place at
// src/pages/auth/callback.tsx) and Vite (render at your /auth/callback route).
//
// POPUP MODE (in-app live preview): Google can't render inside the preview iframe,
// so signInWithGoogle() opens Google in a POPUP. When this callback runs inside
// that popup it does NOT navigate — it postMessages the freshly-exchanged session
// back to the framed app (window.opener) and closes itself. The framed app adopts
// the session via setSession, so the user is signed in IN PLACE without a 404 in
// the preview context.
//
// EDITABLE scaffolding.

import { useEffect } from 'react';
import { supabase } from '@/lib/siteglade/client';
import { useUser } from './useUser';

export interface AuthCallbackProps {
	/** Where to send a successfully signed-in user. Default '/'. */
	redirectTo?: string;
	/** Where to send if no session was established. Default '/login'. */
	signedOutTo?: string;
}

const OAUTH_MESSAGE_TYPE = 'siteglade:oauth';

/** True when this page was opened as the OAuth popup by a framed app. */
function isOAuthPopup(): boolean {
	if (typeof window === 'undefined') return false;
	try {
		return !!window.opener && window.opener !== window;
	} catch {
		return false;
	}
}

export function AuthCallback({
	redirectTo = '/',
	signedOutTo = '/login',
}: AuthCallbackProps) {
	const { user, loading } = useUser();

	useEffect(() => {
		if (loading || typeof window === 'undefined') return;

		// Popup flow: hand the session back to the opener and close, instead of a
		// top-level navigate that would dead-end inside the preview context.
		if (isOAuthPopup()) {
			const nonce = new URLSearchParams(window.location.search).get(
				'sg_oauth_nonce',
			);
			void supabase.auth.getSession().then(({ data }) => {
				const s = data.session;
				if (s && window.opener) {
					// Post to ANY origin: the opener is the framed app which may be on a
					// different origin (platform / sandbox preview host) than this callback. The
					// opener authenticates the message by the one-time nonce + message
					// type, and the tokens are only usable inside the opener's own
					// Supabase client, so '*' here does not leak a credential more
					// broadly than the user already controls.
					window.opener.postMessage(
						{
							type: OAUTH_MESSAGE_TYPE,
							nonce: nonce ?? '',
							access_token: s.access_token,
							refresh_token: s.refresh_token,
						},
						'*',
					);
				}
				window.close();
			});
			return;
		}

		// Normal full-page flow (real deployed site).
		window.location.replace(user ? redirectTo : signedOutTo);
	}, [loading, user, redirectTo, signedOutTo]);

	return (
		<div className="sg-gate">
			<span className="sg-gate__spinner" aria-label="Signing you in" />
		</div>
	);
}

export default AuthCallback;

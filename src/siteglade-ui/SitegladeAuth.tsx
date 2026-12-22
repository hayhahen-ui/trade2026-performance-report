// Siteglade auth — the all-in-one, themeable sign-in / sign-up panel.
//
// This is the ONE component you drop in to get a working, secure auth screen:
// email + password login and signup, "Continue with Google", forgot-password,
// and an automatic CAPTCHA challenge if the gateway asks for one. It calls the
// LOCKED auth helpers (src/lib/siteglade/auth.ts) which talk to the Siteglade
// gateway, so isolation + lockout are enforced server-side and you write no auth
// logic.
//
// EDITABLE scaffolding — RESTYLE it to your brand: edit auth.css (or override its
// CSS variables), change the copy/props, or rework the markup. The only thing you
// must keep is the calls into '@/lib/siteglade/auth'. Navigation uses
// window.location so it works in BOTH Next.js and Vite + React with no router.
//
// Minimal usage:
//   import { SitegladeAuth } from '@/siteglade-ui';
//   export default function LoginPage() { return <SitegladeAuth redirectTo="/dashboard" />; }

import { useCallback, useState, useEffect } from 'react';
import {
	signIn,
	getAuthMethods,
	signUp,
	signInWithGoogle,
	resetPassword,
	SitegladeAuthError,
	type AuthResult,
} from '@/lib/siteglade/auth';
import { Turnstile } from './Turnstile';

type Mode = 'login' | 'signup' | 'reset';

export interface SitegladeAuthProps {
	/** Initial tab. Default 'login'. */
	mode?: 'login' | 'signup';
	/** Where to send the user after a successful sign-in. Default '/'. */
	redirectTo?: string;
	/**
	 * Called after a successful sign-in INSTEAD of the default redirect. Use this
	 * for single-page (Vite) apps that show content inline rather than navigating.
	 */
	onAuthenticated?: (result: AuthResult) => void;
	/** Headline copy. Sensible defaults per mode if omitted. */
	title?: string;
	subtitle?: string;
	/** Extra class on the root, so you can scope brand overrides. */
	className?: string;
	/** Hide the "Continue with Google" button. */
	hideGoogle?: boolean;
	/**
	 * THIS site's brand, shown above the form. Generic + per-site — never the
	 * Siteglade brand. Pass a logo image URL, a name, or both. With neither, the
	 * brand header is omitted entirely.
	 */
	logoSrc?: string;
	brandName?: string;
}

/** Per-site brand header: the site's own logo + name (no Siteglade marks). */
export function AuthBrand({
	logoSrc,
	brandName,
}: {
	logoSrc?: string;
	brandName?: string;
}) {
	if (!logoSrc && !brandName) return null;
	return (
		<div className="sg-auth__brand">
			{logoSrc && (
				<img
					className="sg-auth__brand-logo"
					src={logoSrc}
					alt={brandName ? `${brandName} logo` : ''}
				/>
			)}
			{brandName && <span className="sg-auth__brand-name">{brandName}</span>}
		</div>
	);
}

function navigate(to: string): void {
	if (typeof window !== 'undefined') window.location.assign(to);
}

export function SitegladeAuth({
	mode: initialMode = 'login',
	redirectTo = '/',
	onAuthenticated,
	title,
	subtitle,
	className,
	hideGoogle = false,
	logoSrc,
	brandName,
}: SitegladeAuthProps) {
	const [mode, setMode] = useState<Mode>(initialMode);
	const [methods, setMethods] = useState({
		emailPasswordEnabled: true,
		googleEnabled: false,
		signupEnabled: true,
	});
	useEffect(() => {
		let active = true;
		getAuthMethods()
			.then((value) => {
				if (active) {
					setMethods(value);
					if (!value.signupEnabled) setMode('login');
				}
			})
			.catch(() => {});
		return () => {
			active = false;
		};
	}, []);
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [captchaRequired, setCaptchaRequired] = useState(false);
	const [captchaToken, setCaptchaToken] = useState<string | undefined>();

	const reset = () => {
		setError(null);
		setNotice(null);
	};

	const handleAuthSuccess = useCallback(
		(result: AuthResult) => {
			if (result.needsEmailConfirmation) {
				setNotice('Check your inbox to confirm your email, then sign in.');
				setMode('login');
				return;
			}
			if (onAuthenticated) onAuthenticated(result);
			else navigate(redirectTo);
		},
		[onAuthenticated, redirectTo],
	);

	const submitCredentials = useCallback(
		async (e: React.FormEvent) => {
			e.preventDefault();
			reset();
			setBusy(true);
			try {
				const creds = { email, password, captchaToken };
				const result =
					mode === 'signup' ? await signUp(creds) : await signIn(creds);
				handleAuthSuccess(result);
			} catch (err) {
				if (err instanceof SitegladeAuthError && err.captchaRequired) {
					setCaptchaRequired(true);
					setError('Please complete the verification below, then try again.');
				} else if (
					err instanceof SitegladeAuthError &&
					err.status === 409 &&
					mode === 'signup'
				) {
					// This email already has a Siteglade account (one email = one account
					// across all sites). Switch to sign-in, keep the typed email, and tell
					// the user to log in to ADD this site to their account.
					setMode('login');
					// email is already in state from the form input — leave it prefilled.
					setError(null);
					setNotice(
						'This email already has an account — sign in to add this site to it.',
					);
				} else if (mode === 'signup') {
					setError(
						err instanceof Error
							? err.message
							: 'Could not create your account.',
					);
				} else {
					// Never reveal whether the email exists. The Google hint is
					// GENERIC (it does not confirm the address exists) and clears up
					// the most common confusion: an account created with Google has no
					// password, so trying email + password here can never work.
					setError(
						'Incorrect email or password. If you created this account with Google, use "Continue with Google" instead.',
					);
				}
			} finally {
				setBusy(false);
			}
		},
		[email, password, captchaToken, mode, handleAuthSuccess],
	);

	const submitReset = useCallback(
		async (e: React.FormEvent) => {
			e.preventDefault();
			reset();
			setBusy(true);
			try {
				await resetPassword(email);
			} catch {
				/* swallow — never reveal whether the email exists */
			} finally {
				setBusy(false);
				setNotice('If that email exists, a reset link is on its way.');
			}
		},
		[email],
	);

	const onGoogle = useCallback(async () => {
		reset();
		setBusy(true);
		try {
			// Hand over the SAME destination the email/password path uses. Google sign-in
			// finishes inside the locked helper (popup + postMessage, or a full-page
			// redirect), so this component never gets an AuthResult to run through
			// handleAuthSuccess — the helper navigates for us instead. Passing nothing
			// here is what left people signed in but still staring at the login form:
			// the helper could only reload, and /login re-renders this form regardless of
			// who is signed in. Where the tokens come BACK to is decided by the helper
			// from this window's own origin, so it stays correct inside the live preview.
			await signInWithGoogle(redirectTo);
		} catch (err) {
			setError(
				err instanceof Error ? err.message : 'Could not start Google sign-in.',
			);
		} finally {
			setBusy(false);
		}
	}, [redirectTo]);

	const onCaptchaToken = useCallback((token: string) => {
		setCaptchaToken(token);
		setError(null);
	}, []);

	const heading =
		title ??
		(mode === 'signup'
			? 'Create your account'
			: mode === 'reset'
				? 'Reset your password'
				: 'Welcome back');
	const sub =
		subtitle ??
		(mode === 'signup'
			? 'Sign up to get started.'
			: mode === 'reset'
				? "We'll email you a link to set a new password."
				: 'Sign in to continue.');

	return (
		<div className={className ? `sg-auth ${className}` : 'sg-auth'}>
			<AuthBrand logoSrc={logoSrc} brandName={brandName} />
			<div className="sg-auth__head">
				<h1 className="sg-auth__title">{heading}</h1>
				<p className="sg-auth__subtitle">{sub}</p>
			</div>

			{mode !== 'reset' && (
				<div
					className="sg-auth__tabs"
					role="tablist"
					aria-label="Authentication"
				>
					<button
						type="button"
						role="tab"
						aria-selected={mode === 'login'}
						className="sg-auth__tab"
						onClick={() => {
							setMode('login');
							reset();
						}}
					>
						Sign in
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={mode === 'signup'}
						hidden={!methods.signupEnabled}
						className="sg-auth__tab"
						onClick={() => {
							setMode('signup');
							reset();
						}}
					>
						Create account
					</button>
				</div>
			)}

			{error && (
				<p role="alert" aria-live="assertive" className="sg-auth__error">
					{error}
				</p>
			)}
			{notice && (
				<p role="status" aria-live="polite" className="sg-auth__notice">
					{notice}
				</p>
			)}

			{mode === 'reset' ? (
				<form className="sg-auth__form" onSubmit={submitReset}>
					<div className="sg-auth__field">
						<label className="sg-auth__label" htmlFor="sg-email">
							Email
						</label>
						<input
							id="sg-email"
							className="sg-auth__input"
							type="email"
							autoComplete="email"
							required
							value={email}
							onChange={(e) => setEmail(e.target.value)}
						/>
					</div>
					<button
						type="submit"
						className="sg-auth__btn sg-auth__btn--primary"
						disabled={busy}
					>
						{busy ? 'Sending…' : 'Send reset link'}
					</button>
					<button
						type="button"
						className="sg-auth__link"
						onClick={() => {
							setMode('login');
							reset();
						}}
					>
						← Back to sign in
					</button>
				</form>
			) : (
				<form className="sg-auth__form" onSubmit={submitCredentials}>
					{methods.emailPasswordEnabled && (
						<>
							<div className="sg-auth__field">
								<label className="sg-auth__label" htmlFor="sg-email">
									Email
								</label>
								<input
									id="sg-email"
									className="sg-auth__input"
									type="email"
									autoComplete="email"
									required
									value={email}
									onChange={(e) => setEmail(e.target.value)}
								/>
							</div>
							<div className="sg-auth__field">
								<div className="sg-auth__row">
									<label className="sg-auth__label" htmlFor="sg-password">
										Password
									</label>
									{mode === 'login' && (
										<button
											type="button"
											className="sg-auth__link"
											onClick={() => {
												setMode('reset');
												reset();
											}}
										>
											Forgot password?
										</button>
									)}
								</div>
								<input
									id="sg-password"
									className="sg-auth__input"
									type="password"
									autoComplete={
										mode === 'signup' ? 'new-password' : 'current-password'
									}
									required
									minLength={mode === 'signup' ? 8 : undefined}
									value={password}
									onChange={(e) => setPassword(e.target.value)}
								/>
							</div>

							{captchaRequired && <Turnstile onToken={onCaptchaToken} />}

							<button
								type="submit"
								className="sg-auth__btn sg-auth__btn--primary"
								disabled={busy || (captchaRequired && !captchaToken)}
							>
								{busy
									? mode === 'signup'
										? 'Creating account…'
										: 'Signing in…'
									: mode === 'signup'
										? 'Create account'
										: 'Sign in'}
							</button>
						</>
					)}
					{!hideGoogle && methods.googleEnabled && (
						<>
							<div className="sg-auth__divider">or</div>
							<button
								type="button"
								className="sg-auth__btn sg-auth__btn--google"
								onClick={onGoogle}
								disabled={busy}
							>
								<GoogleIcon />
								Continue with Google
							</button>
						</>
					)}
				</form>
			)}
		</div>
	);
}

function GoogleIcon() {
	return (
		<svg
			className="sg-auth__google-icon"
			viewBox="0 0 24 24"
			aria-hidden="true"
			focusable="false"
		>
			<path
				fill="#4285F4"
				d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
			/>
			<path
				fill="#34A853"
				d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.26 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
			/>
			<path
				fill="#FBBC05"
				d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
			/>
			<path
				fill="#EA4335"
				d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38Z"
			/>
		</svg>
	);
}

export default SitegladeAuth;

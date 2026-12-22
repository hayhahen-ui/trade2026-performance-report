// Siteglade auth — set a new password (the page a reset link lands on).
//
// The LOCKED client auto-detects the recovery token in the URL (detectSessionInUrl)
// and establishes a temporary session; this form then sets the new password via the
// locked updatePassword helper. Mount it at /auth/reset (Next) or your reset route
// (Vite). EDITABLE scaffolding.

import { useState } from 'react';
import { updatePassword } from '@/lib/siteglade/auth';
import { AuthBrand } from './SitegladeAuth';

export interface SetNewPasswordProps {
	/** Where to send the user after the password is changed. Default '/'. */
	redirectTo?: string;
	title?: string;
	/** THIS site's brand (generic, per-site). Matches <SitegladeAuth>. */
	logoSrc?: string;
	brandName?: string;
}

export function SetNewPassword({
	redirectTo = '/',
	title = 'Choose a new password',
	logoSrc,
	brandName,
}: SetNewPasswordProps) {
	const [password, setPassword] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function onSubmit(e: React.FormEvent) {
		e.preventDefault();
		setError(null);
		setBusy(true);
		try {
			await updatePassword(password);
			if (typeof window !== 'undefined') window.location.replace(redirectTo);
		} catch (err) {
			setError(
				err instanceof Error ? err.message : 'Could not update your password.',
			);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="sg-auth">
			<AuthBrand logoSrc={logoSrc} brandName={brandName} />
			<div className="sg-auth__head">
				<h1 className="sg-auth__title">{title}</h1>
				<p className="sg-auth__subtitle">Enter a new password for your account.</p>
			</div>
			{error && (
				<p role="alert" className="sg-auth__error">
					{error}
				</p>
			)}
			<form className="sg-auth__form" onSubmit={onSubmit}>
				<div className="sg-auth__field">
					<label className="sg-auth__label" htmlFor="sg-new-password">
						New password
					</label>
					<input
						id="sg-new-password"
						className="sg-auth__input"
						type="password"
						autoComplete="new-password"
						required
						minLength={8}
						value={password}
						onChange={(e) => setPassword(e.target.value)}
					/>
				</div>
				<button
					type="submit"
					className="sg-auth__btn sg-auth__btn--primary"
					disabled={busy}
				>
					{busy ? 'Saving…' : 'Save new password'}
				</button>
			</form>
		</div>
	);
}

export default SetNewPassword;

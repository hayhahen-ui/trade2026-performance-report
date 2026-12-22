// Siteglade auth — inline gate (no router required).
//
// The simplest way to protect content in a SINGLE-PAGE app (e.g. the Vite + React
// template, which has no router): when signed out it shows the <SitegladeAuth>
// panel inline; once the user signs in, useUser() updates via onAuthChange and the
// gate automatically swaps to your children — no navigation, no routes.
//
// EDITABLE scaffolding. Usage:
//   <AuthGate><Dashboard /></AuthGate>

import { type ReactNode } from 'react';
import { useUser } from './useUser';
import { SitegladeAuth } from './SitegladeAuth';

export interface AuthGateProps {
	children: ReactNode;
	/** Shown while the auth state is still loading. */
	fallback?: ReactNode;
	/** Custom signed-out UI. Defaults to a centered <SitegladeAuth /> panel. */
	signedOut?: ReactNode;
}

export function AuthGate({ children, fallback, signedOut }: AuthGateProps) {
	const { user, loading } = useUser();

	if (loading) {
		return (
			<>
				{fallback ?? (
					<div className="sg-gate">
						<span className="sg-gate__spinner" aria-label="Loading" />
					</div>
				)}
			</>
		);
	}

	if (!user) {
		return (
			<>
				{signedOut ?? (
					<div className="sg-gate">
						{/* onAuthenticated is a no-op: useUser() updates on sign-in and this
						    gate re-renders to show the children automatically. */}
						<SitegladeAuth onAuthenticated={() => {}} />
					</div>
				)}
			</>
		);
	}

	return <>{children}</>;
}

export default AuthGate;

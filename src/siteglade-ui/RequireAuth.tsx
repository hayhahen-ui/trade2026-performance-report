// Siteglade auth — route guard for multi-page apps.
//
// Wrap a protected page's content; signed-out visitors are redirected to your
// login route. Uses window.location so it works in BOTH Next.js and Vite + React.
// For single-page (Vite) apps that show auth inline instead of navigating, prefer
// <AuthGate> from this same folder.
//
// EDITABLE scaffolding. Usage:
//   <RequireAuth><Dashboard /></RequireAuth>

import { useEffect, type ReactNode } from 'react';
import { useUser } from './useUser';

export interface RequireAuthProps {
	children: ReactNode;
	/** Where to send signed-out visitors. Default '/login'. */
	redirectTo?: string;
	/** Shown while the auth state is still loading. */
	fallback?: ReactNode;
}

export function RequireAuth({
	children,
	redirectTo = '/login',
	fallback,
}: RequireAuthProps) {
	const { user, loading } = useUser();

	useEffect(() => {
		if (!loading && !user && typeof window !== 'undefined') {
			window.location.replace(redirectTo);
		}
	}, [loading, user, redirectTo]);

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
	if (!user) return null;
	return <>{children}</>;
}

export default RequireAuth;

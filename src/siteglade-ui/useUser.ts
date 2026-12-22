// Siteglade auth — the useUser() hook. EDITABLE scaffolding (restyle/extend it
// freely). It reflects the current signed-in user and live-updates on sign in /
// out. Safe during SSR/prerender: it starts in a loading state and resolves in
// the browser.

import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { getUser, onAuthChange } from '@/lib/siteglade/auth';

export interface UseUserResult {
	/** The signed-in user, or null when signed out / still loading. */
	user: User | null;
	/** True until the first auth check resolves. */
	loading: boolean;
	/** Convenience flag — true once a user is present. */
	isSignedIn: boolean;
}

export function useUser(): UseUserResult {
	const [user, setUser] = useState<User | null>(null);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let active = true;
		getUser()
			.then((u) => {
				if (!active) return;
				setUser(u);
				setLoading(false);
			})
			.catch(() => {
				if (active) setLoading(false);
			});
		const unsubscribe = onAuthChange((u) => {
			if (active) setUser(u);
		});
		return () => {
			active = false;
			unsubscribe();
		};
	}, []);

	return { user, loading, isSignedIn: !!user };
}

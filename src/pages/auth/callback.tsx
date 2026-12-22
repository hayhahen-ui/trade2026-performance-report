// Siteglade auth — /auth/callback (Next.js pages router). Google sign-in and
// reset links redirect here; the locked client completes the exchange and this
// bounces the user home. EDITABLE scaffolding.
import { AuthCallback } from '@/siteglade-ui';

export default function AuthCallbackPage() {
	return <AuthCallback redirectTo="/" signedOutTo="/login" />;
}

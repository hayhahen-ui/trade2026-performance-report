// Siteglade auth — /auth/reset (Next.js pages router). The page a password-reset
// email links to; the locked client establishes a temporary session and this form
// sets the new password. EDITABLE scaffolding.
import { SetNewPassword } from '@/siteglade-ui';

export default function ResetPasswordPage() {
	return (
		<main className="sg-auth-page">
			<SetNewPassword
				redirectTo="/"
				brandName={"GitHub"}
				// logoSrc="/logo.svg"
			/>
		</main>
	);
}

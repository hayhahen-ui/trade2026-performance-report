// Siteglade auth — /signup (Next.js pages router). EDITABLE scaffolding.
// Pass logoSrc/brandName so the card shows THIS site's brand.
import { SitegladeAuth } from '@/siteglade-ui';

export default function SignupPage() {
	return (
		<main className="sg-auth-page">
			<SitegladeAuth
				mode="signup"
				redirectTo="/"
				brandName={"GitHub"}
				// logoSrc="/logo.svg"
			/>
		</main>
	);
}

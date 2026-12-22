// Siteglade auth — /login (Next.js pages router). EDITABLE scaffolding: restyle
// the page chrome and pass props to <SitegladeAuth>; the wiring is done for you.
// The .sg-auth-page wrapper provides the soft, centered backdrop the card is
// designed for. Pass logoSrc/brandName so the card shows THIS site's brand.
import { SitegladeAuth } from '@/siteglade-ui';

export default function LoginPage() {
	return (
		<main className="sg-auth-page">
			<SitegladeAuth
				mode="login"
				redirectTo="/"
				brandName={"GitHub"}
				// logoSrc="/logo.svg"
			/>
		</main>
	);
}

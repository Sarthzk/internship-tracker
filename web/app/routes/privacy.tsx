import { aiNames, aiProviders, PROVIDERS } from "~/.server/ai";
import type { Route } from "./+types/privacy";

export function loader({ context }: Route.LoaderArgs) {
	const inUse = aiProviders(context.cloudflare.env);
	// Kit off: name the one it would use.
	const providers = inUse.length ? inUse : [PROVIDERS[0]];
	return { ai: aiNames(providers), many: providers.length > 1 };
}

export function meta() {
	return [{ title: "Privacy | ZeroYOE" }];
}

export default function Privacy({ loaderData: { ai, many } }: Route.ComponentProps) {
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>Privacy</h1>
			</div>
			<div className="prose">
				<p>
					ZeroYOE lists public internship postings from official company careers pages. You can
					browse without an account.
				</p>
				<h2>What we store if you sign in</h2>
				<p>
					Your name, the email or Telegram id your sign-in provider gives us, and your profile
					picture link. If you use features that need it later, such as saved internships or asking
					to hear when the pass opens, we store those too.
				</p>
				<p>
					If you have a ZeroYOE pass, we store when it ends and how you got it, and we mark which
					application kits were made with it, and which companies you watch.
				</p>
				<h2>What we do not do</h2>
				<p>
					We do not sell data, show ads, or share your details with companies. Sign-in passwords
					never reach us: Google, GitHub and Telegram handle them.
				</p>
				<h2>Daily email</h2>
				<p>
					Off unless you turn it on. Resend, an email service, receives your address and the message
					in order to deliver it. Every email has a link that stops them.
				</p>
				<h2>Resume and application kit</h2>
				<p>
					If you add a resume we store its text, without email addresses, phone numbers or links,
					and the kits you make. The PDF stays on your device. When you ask for a kit, your resume
					text, degree, graduation year and the job description you paste go to {ai},{" "}
					{many ? "AI services, one of which writes it" : "an AI service, which writes it"}. We ask
					you before a new service gets your resume. We do not keep the description. An interview
					sheet, part of the pass, sends the same things with the role's listed skills, and we store
					the sheet.
				</p>
				<h2>Your control</h2>
				<p>
					On your account page you can download everything we hold about you, or delete your
					account. Deleting removes your data from our database, with one exception: if you used a
					free application kit, we keep how many you used under a scrambled code made from your
					sign-in, so a new account does not get them again. It holds no name, email or resume.
				</p>
				<h2>Cookies and analytics</h2>
				<p>
					While you are signed in we use a session cookie, and a second small cookie that only says
					someone is signed in, so your name can be shown quickly. Visitor counts, if any, come from
					cookie-free analytics.
				</p>
				<h2>Spam protection</h2>
				<p>
					The early-access form uses Cloudflare Turnstile to keep bots out. Cloudflare checks
					technical details of your browser and your IP address for this.
				</p>
			</div>
		</main>
	);
}

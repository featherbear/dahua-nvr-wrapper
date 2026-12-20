import { fail, redirect } from '@sveltejs/kit';
import { authDisabled, createSession, SESSION_COOKIE, verifyLogin } from '#lib/server/auth.ts';

const attempts = new Map<string, { n: number; until: number }>();

export function load({ locals }) {
	if (locals.user && !authDisabled()) redirect(303, '/live');
	return {};
}

export const actions = {
	default: async ({ request, cookies, url, getClientAddress }) => {
		const ip = getClientAddress();
		const a = attempts.get(ip);
		if (a && a.until > Date.now()) return fail(429, { error: 'Too many attempts. Wait a minute and try again.', username: '' });

		const form = await request.formData();
		const name = String(form.get('username') ?? '').trim();
		const password = String(form.get('password') ?? '');
		if (!verifyLogin(name, password)) {
			const n = (a?.n ?? 0) + 1;
			attempts.set(ip, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
			return fail(400, { error: 'That username and password don’t match.', username: name });
		}
		attempts.delete(ip);
		const s = createSession(name);
		// Secure only over HTTPS: on a plain-HTTP VPN address a Secure cookie would be dropped.
		cookies.set(SESSION_COOKIE, s.value, { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: s.maxAge });
		const next = url.searchParams.get('next');
		redirect(303, next && next.startsWith('/') && !next.startsWith('//') ? next : '/live');
	}
};

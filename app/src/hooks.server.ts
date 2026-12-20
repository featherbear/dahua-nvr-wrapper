import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { assertAuthConfigured, readSession, SESSION_COOKIE } from '#lib/server/auth.ts';

const PUBLIC = ['/login', '/api/auth/check'];

export const handle: Handle = async ({ event, resolve }) => {
	assertAuthConfigured();
	const user = readSession(event.cookies.get(SESSION_COOKIE));
	event.locals.user = user;
	const path = event.url.pathname;

	if (!user && !PUBLIC.some((p) => path === p || path.startsWith(p + '/'))) {
		if (path.startsWith('/api/')) {
			return new Response(JSON.stringify({ message: 'Sign in required' }), {
				status: 401,
				headers: { 'content-type': 'application/json' }
			});
		}
		redirect(303, `/login?next=${encodeURIComponent(path + event.url.search)}`);
	}

	const response = await resolve(event);
	response.headers.set('x-frame-options', 'DENY');
	response.headers.set('referrer-policy', 'same-origin');
	return response;
};

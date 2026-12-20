import { redirect } from '@sveltejs/kit';
import { SESSION_COOKIE } from '#lib/server/auth.ts';

export function POST({ cookies, url }) {
	cookies.delete(SESSION_COOKIE, { path: '/', secure: url.protocol === 'https:' });
	redirect(303, '/login');
}

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from './config.ts';

export const SESSION_COOKIE = 'cam_session';
const SESSION_DAYS = 30;

interface User {
	name: string;
	salt: string;
	hash: string;
}

/** APP_USERS="andrew:<salt hex>:<scrypt hex>,other:..." */
function users(): User[] {
	return config.users
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
		.map((s) => {
			const [name, salt, hash] = s.split(':');
			return { name, salt, hash };
		});
}

export const authDisabled = () => users().length === 0;

/** Called from the request hook, not at import, so the production build can analyse this module. */
export function assertAuthConfigured() {
	if (authDisabled() && config.production) throw new Error('APP_USERS must be set in production (run `pnpm hash-password`)');
	if (!config.sessionSecret && config.production) throw new Error('APP_SESSION_SECRET must be set in production');
}


const secret = () => config.sessionSecret || (config.production ? '' : 'dev-only-secret');

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
	return { salt, hash: scryptSync(password, salt, 32).toString('hex') };
}

export function verifyLogin(name: string, password: string): boolean {
	const u = users().find((x) => x.name === name);
	// Hash anyway so timing does not reveal which usernames exist.
	const { hash } = hashPassword(password, u?.salt ?? 'x'.repeat(32));
	if (!u) return false;
	return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(u.hash, 'hex'));
}

const sign = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url');

export function createSession(name: string) {
	const payload = Buffer.from(JSON.stringify({ u: name, exp: Date.now() + SESSION_DAYS * 86_400_000 })).toString('base64url');
	return { value: `${payload}.${sign(payload)}`, maxAge: SESSION_DAYS * 86_400 };
}

export function readSession(cookie: string | undefined): string | null {
	if (authDisabled()) return 'dev';
	if (!cookie) return null;
	const [payload, sig] = cookie.split('.');
	if (!payload || !sig) return null;
	const expected = sign(payload);
	if (expected.length !== sig.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
	try {
		const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
		if (typeof u !== 'string' || Date.now() > exp) return null;
		return users().some((x) => x.name === u) ? u : null;
	} catch {
		return null;
	}
}

// Used by Caddy's forward_auth to gate the go2rtc websocket behind an app session.
export function GET({ locals }) {
	return new Response(null, { status: locals.user ? 204 : 401 });
}

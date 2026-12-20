import { existsSync } from 'node:fs';
import path from 'node:path';

// In dev the repo-root .env holds the NVR credentials; in Docker they arrive as real env vars.
if (!process.env.NVR_HOST) {
	for (const p of ['.env', '../.env']) {
		if (existsSync(p)) {
			process.loadEnvFile(p);
			break;
		}
	}
}

function required(name: string): string {
	const v = process.env[name];
	if (!v) throw new Error(`Missing environment variable ${name}`);
	return v;
}

export const config = {
	// getters: checked when first used, so `vite build` works without NVR credentials
	nvr: {
		get host() {
			return required('NVR_HOST');
		},
		get user() {
			return required('NVR_USER');
		},
		get pass() {
			return required('NVR_PASS');
		},
		rtspPort: Number(process.env.NVR_RTSP_PORT ?? 554)
	},
	go2rtc: {
		/** where the app server reaches the go2rtc API (never exposed to browsers) */
		api: process.env.GO2RTC_API ?? 'http://127.0.0.1:1984/go2rtc',
		/** path prefix browsers use for the go2rtc websocket, proxied by Vite (dev) or Caddy (prod) */
		publicBase: process.env.GO2RTC_PUBLIC_BASE ?? '/go2rtc'
	},
	dataDir: path.resolve(process.env.DATA_DIR ?? './data'),
	ffmpeg: process.env.FFMPEG_PATH ?? 'ffmpeg',
	maxExportSeconds: Number(process.env.MAX_EXPORT_SECONDS ?? 1800),
	/** "name:salt:hash,..." from `pnpm hash-password`; empty means dev auto-login */
	users: process.env.APP_USERS ?? '',
	sessionSecret: process.env.APP_SESSION_SECRET ?? '',
	production: process.env.NODE_ENV === 'production'
};

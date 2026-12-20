import { randomBytes } from 'node:crypto';
import { config } from './config.ts';
import { getCameras, rtspUrl } from './dahua.ts';
import { parseNvr, rtspTime } from '../time.ts';

const api = (path: string) => `${config.go2rtc.api}${path}`;

async function putStream(name: string, sources: string[]) {
	const qs = new URLSearchParams({ name });
	for (const s of sources) qs.append('src', s);
	const res = await fetch(api(`/api/streams?${qs}`), { method: 'PUT' });
	if (!res.ok) throw new Error(`go2rtc PUT ${name}: ${res.status} ${await res.text()}`);
}

async function deleteStream(name: string) {
	await fetch(api(`/api/streams?src=${encodeURIComponent(name)}`), { method: 'DELETE' }).catch(() => {});
}

/**
 * Each stream gets the native RTSP source plus an on-demand ffmpeg H.264 source.
 * go2rtc only starts ffmpeg when a connected client cannot take the native codec.
 */
const withFallback = (name: string, rtsp: string) => [rtsp, `ffmpeg:${name}#video=h264`];

export const liveName = (channel: number, quality: 'main' | 'sub') => `ch${channel}_${quality}`;

let liveCheck: { at: number; p: Promise<void> } | null = null;

/**
 * Make sure every camera's live streams exist in go2rtc. go2rtc keeps API-added streams
 * only in memory here, so after a go2rtc restart they are re-registered on the next page load.
 * The check is one cheap GET, cached for 15 s.
 */
export function ensureLiveStreams(): Promise<void> {
	if (liveCheck && Date.now() - liveCheck.at < 15_000) return liveCheck.p;
	const p = (async () => {
		const res = await fetch(api('/api/streams'));
		if (!res.ok) throw new Error(`go2rtc unavailable (${res.status})`);
		const have = new Set(Object.keys((await res.json()) ?? {}));
		const cams = await getCameras();
		for (const c of cams) {
			for (const q of ['main', 'sub'] as const) {
				const name = liveName(c.channel, q);
				if (have.has(name)) continue;
				await putStream(name, withFallback(name, rtspUrl(`cam/realmonitor?channel=${c.channel}&subtype=${q === 'main' ? 0 : 1}`)));
			}
		}
	})().catch((e) => {
		liveCheck = null;
		throw e;
	});
	liveCheck = { at: Date.now(), p };
	return p;
}

// ---------- playback sessions ----------

const playbacks = new Map<string, number>(); // name -> created at
const PLAYBACK_TTL = 2 * 60 * 60_000;

setInterval(() => {
	const now = Date.now();
	for (const [name, at] of playbacks) {
		if (now - at > PLAYBACK_TTL) {
			playbacks.delete(name);
			void deleteStream(name);
		}
	}
}, 60_000).unref();

/**
 * Register a temporary go2rtc stream replaying `channel` from NVR time `start`.
 * This NVR records the main stream only (substream playback answers 404), so replay is always main.
 */
export async function startPlayback(channel: number, start: string): Promise<string> {
	const s = parseNvr(start);
	const e = s + 6 * 60 * 60_000;
	const name = `pb_${randomBytes(6).toString('hex')}`;
	const path = `cam/playback?channel=${channel}&subtype=0&starttime=${rtspTime(s)}&endtime=${rtspTime(e)}`;
	await putStream(name, withFallback(name, rtspUrl(path)));
	playbacks.set(name, Date.now());
	return name;
}

export async function stopPlayback(name: string) {
	if (!playbacks.has(name)) return;
	playbacks.delete(name);
	await deleteStream(name);
}

import { getCameras } from '#lib/server/dahua.ts';
import { ensureLiveStreams, liveName } from '#lib/server/go2rtc.ts';
import { nextExportId } from '#lib/server/exports.ts';
import { config } from '#lib/server/config.ts';

export async function load({ locals, url }) {
	if (url.pathname === '/login') return { user: null, cameras: [], streamBase: '', nvr: '', nvrError: null, videoError: null, nextExportId: '', maxExportSeconds: 0 };
	let nvrError: string | null = null;
	let videoError: string | null = null; // go2rtc (the video relay) down, NVR fine
	let cameras: Awaited<ReturnType<typeof getCameras>> = [];
	try {
		cameras = await getCameras();
	} catch (e) {
		nvrError = (e as Error).message;
	}
	if (!nvrError) {
		try {
			await ensureLiveStreams();
		} catch (e) {
			videoError = (e as Error).message;
		}
	}
	return {
		user: locals.user,
		nvr: config.nvr.host,
		nvrError,
		videoError,
		streamBase: config.go2rtc.publicBase,
		nextExportId: await nextExportId(),
		maxExportSeconds: config.maxExportSeconds,
		cameras: cameras.map((c) => ({
			...c,
			live: { main: liveName(c.channel, 'main'), sub: liveName(c.channel, 'sub') }
		}))
	};
}

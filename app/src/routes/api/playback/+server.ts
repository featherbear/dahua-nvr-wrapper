import { error, json } from '@sveltejs/kit';
import { startPlayback, stopPlayback } from '#lib/server/go2rtc.ts';
import { getCameras } from '#lib/server/dahua.ts';

const TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export async function POST({ request }) {
	const body = (await request.json()) as { channel?: number; start?: string };
	if (!body.start || !TIME.test(body.start)) error(400, 'Bad start time');
	const cams = await getCameras();
	if (!cams.some((c) => c.channel === body.channel)) error(400, 'Unknown camera');
	const stream = await startPlayback(body.channel!, body.start);
	return json({ stream });
}

export async function DELETE({ url }) {
	const name = url.searchParams.get('stream');
	if (name && /^pb_[0-9a-f]{12}$/.test(name)) await stopPlayback(name);
	return new Response(null, { status: 204 });
}

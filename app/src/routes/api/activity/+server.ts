import { error, json } from '@sveltejs/kit';
import { binsFor, eventsFrom, type BinLevel, type MotionEvent } from '#lib/activity.ts';
import { findFiles, getCameras, getNvrTime } from '#lib/server/dahua.ts';
import { addDays, dayOf } from '#lib/time.ts';

export interface ActivityResponse {
	date: string;
	now: string;
	cameras: { channel: number; bins: BinLevel[]; events: MotionEvent[] }[];
}

const cache = new Map<string, { at: number; data: ActivityResponse }>();

export async function GET({ url }) {
	const now = await getNvrTime();
	const today = dayOf(now);
	const date = url.searchParams.get('date') ?? today;
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) error(400, 'Bad date');
	if (date > today) error(400, 'That date is in the future');

	const hit = cache.get(date);
	const ttl = date === today ? 30_000 : 10 * 60_000;
	if (hit && Date.now() - hit.at < ttl) return json(hit.data);

	const cams = await getCameras();
	const start = `${date} 00:00:00`;
	const end = `${addDays(date, 1)} 00:00:00`;
	// Sequential: the NVR handles a few concurrent find sessions badly.
	const cameras: ActivityResponse['cameras'] = [];
	for (const c of cams) {
		const files = await findFiles(c.channel, start, end);
		cameras.push({ channel: c.channel, bins: binsFor(date, files, date === today ? now : end), events: eventsFrom(files) });
	}
	const data = { date, now, cameras };
	cache.set(date, { at: Date.now(), data });
	return json(data);
}

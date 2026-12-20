import { error } from '@sveltejs/kit';
import { readFile } from 'node:fs/promises';
import { getExport, posterFor } from '#lib/server/exports.ts';

/** Poster frame for an export (generated on first request for older exports). */
export async function GET({ params }) {
	const job = await getExport(params.id);
	if (!job || job.status !== 'ready') error(404, 'No poster');
	const jpg = await posterFor(job).catch(() => null);
	if (!jpg) error(500, "Couldn't make a poster for this clip");
	return new Response(new Uint8Array(await readFile(jpg)), {
		headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' }
	});
}

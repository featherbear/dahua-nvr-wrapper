import { error } from '@sveltejs/kit';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { deleteExport, exportPath, getExport } from '#lib/server/exports.ts';

/**
 * The finished MP4. `?inline=1` is for the in-page preview; without it the browser downloads.
 * Range requests are supported because Safari won't play (and no browser can seek) without them.
 */
export async function GET({ params, url, request }) {
	const job = await getExport(params.id);
	if (!job) error(404, 'No such export');
	if (job.status !== 'ready') error(409, 'This export is not ready');
	const file = exportPath(job)!;
	const st = await stat(file).catch(() => null);
	if (!st) error(410, 'The file is gone');

	const headers: Record<string, string> = {
		'content-type': 'video/mp4',
		'accept-ranges': 'bytes',
		'content-disposition': `${url.searchParams.has('inline') ? 'inline' : 'attachment'}; filename="${job.file}"`
	};
	const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
	if (m && (m[1] || m[2])) {
		let start = m[1] ? Number(m[1]) : st.size - Number(m[2]);
		let end = m[1] && m[2] ? Number(m[2]) : st.size - 1;
		start = Math.max(0, start);
		end = Math.min(end, st.size - 1);
		if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
		return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
			status: 206,
			headers: { ...headers, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': String(end - start + 1) }
		});
	}
	return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
		headers: { ...headers, 'content-length': String(st.size) }
	});
}

export async function DELETE({ params }) {
	if (!(await deleteExport(params.id))) error(404, 'No such export');
	return new Response(null, { status: 204 });
}

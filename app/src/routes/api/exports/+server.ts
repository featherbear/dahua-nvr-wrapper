import { error, json } from '@sveltejs/kit';
import { createExport, listExports, type ExportFormat } from '#lib/server/exports.ts';

const TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export async function GET() {
	return json(await listExports());
}

export async function POST({ request, locals }) {
	const b = (await request.json()) as { channel?: number; start?: string; end?: string; format?: ExportFormat };
	if (!b.start || !b.end || !TIME.test(b.start) || !TIME.test(b.end)) error(400, 'Bad time range');
	if (b.format !== 'h265' && b.format !== 'h264') error(400, 'Bad format');
	try {
		const job = await createExport({ channel: Number(b.channel), start: b.start, end: b.end, format: b.format, by: locals.user ?? 'unknown' });
		return json(job, { status: 201 });
	} catch (e) {
		error(400, (e as Error).message);
	}
}

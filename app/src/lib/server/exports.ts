import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config } from './config.ts';
import { digestGet, getCameras } from './dahua.ts';
import { formatNvr, parseNvr } from '../time.ts';

export type ExportFormat = 'h265' | 'h264';
export type ExportStatus = 'preparing' | 'ready' | 'failed';

export interface ExportJob {
	id: string; // EXP-0003
	seq: number;
	channel: number;
	camera: string;
	start: string;
	end: string;
	seconds: number;
	format: ExportFormat;
	status: ExportStatus;
	progress: number; // 0..1
	bytes: number;
	error: string | null;
	file: string | null;
	createdAt: string; // ISO
	by: string;
}

const dir = () => path.join(config.dataDir, 'exports');
const indexFile = () => path.join(dir(), 'index.json');

let jobs: ExportJob[] | null = null;
let saving = Promise.resolve();

async function load(): Promise<ExportJob[]> {
	if (jobs) return jobs;
	await mkdir(dir(), { recursive: true });
	try {
		jobs = JSON.parse(await readFile(indexFile(), 'utf8')) as ExportJob[];
	} catch {
		jobs = [];
	}
	// Jobs interrupted by a restart can't resume.
	for (const j of jobs) if (j.status === 'preparing') Object.assign(j, { status: 'failed', error: 'Interrupted by a server restart' });
	return jobs;
}

function save() {
	saving = saving.then(async () => {
		const tmp = indexFile() + '.tmp';
		await writeFile(tmp, JSON.stringify(jobs, null, 1));
		await rename(tmp, indexFile());
	});
	return saving;
}

export async function listExports(): Promise<ExportJob[]> {
	return [...(await load())].sort((a, b) => b.seq - a.seq);
}

export async function nextExportId(): Promise<string> {
	const all = await load();
	return fmtId(Math.max(0, ...all.map((j) => j.seq)) + 1);
}

const fmtId = (n: number) => `EXP-${String(n).padStart(4, '0')}`;

export async function getExport(id: string) {
	return (await load()).find((j) => j.id === id) ?? null;
}

export function exportPath(job: ExportJob) {
	return job.file ? path.join(dir(), job.file) : null;
}

const safe = (s: string) => s.replace(/[^\w-]+/g, '-');

export async function createExport(input: { channel: number; start: string; end: string; format: ExportFormat; by: string }) {
	const s = parseNvr(input.start);
	const e = parseNvr(input.end);
	const seconds = (e - s) / 1000;
	if (!(seconds > 0)) throw new Error('The end must be after the start');
	if (seconds > config.maxExportSeconds) throw new Error(`Clips are limited to ${config.maxExportSeconds / 60} minutes`);
	const cam = (await getCameras()).find((c) => c.channel === input.channel);
	if (!cam) throw new Error('Unknown camera');

	const all = await load();
	const seq = Math.max(0, ...all.map((j) => j.seq)) + 1;
	const id = fmtId(seq);
	const file = `${id}_${safe(cam.name)}_${formatNvr(s).slice(0, 10)}_${formatNvr(s).slice(11).replace(/:/g, '')}-${formatNvr(e).slice(11).replace(/:/g, '')}.mp4`;
	const job: ExportJob = {
		id,
		seq,
		channel: cam.channel,
		camera: cam.name,
		start: formatNvr(s),
		end: formatNvr(e),
		seconds,
		format: input.format,
		status: 'preparing',
		progress: 0,
		bytes: 0,
		error: null,
		file,
		createdAt: new Date().toISOString(),
		by: input.by
	};
	all.push(job);
	await save();
	const estimate = ((cam.main.kbps || 4096) * 1000 * seconds) / 8;
	void run(job, estimate).catch(async (err: Error) => {
		Object.assign(job, { status: 'failed', error: err.message, progress: 0 });
		const p = exportPath(job);
		if (p) await rm(p, { force: true });
		await save();
	});
	return job;
}

async function run(job: ExportJob, estimate: number) {
	const q = new URLSearchParams({
		action: 'startLoad',
		channel: String(job.channel),
		startTime: job.start,
		endTime: job.end,
		subtype: '0'
	});
	const res = await digestGet(`/cgi-bin/loadfile.cgi?${q.toString().replace(/\+/g, '%20')}`, AbortSignal.timeout(30 * 60_000));
	if (!res.ok || !res.body) throw new Error(`The NVR refused the download (HTTP ${res.status})`);

	const out = exportPath(job)!;
	const video = job.format === 'h265' ? ['-c:v', 'copy', '-tag:v', 'hvc1'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p'];
	const ff = spawn(config.ffmpeg, [
		'-hide_banner', '-loglevel', 'error',
		'-f', 'dhav', '-i', 'pipe:0',
		...video,
		'-c:a', 'aac', '-b:a', '64k',
		'-movflags', '+faststart',
		'-y', out
	]);
	let stderr = '';
	ff.stderr.on('data', (d) => (stderr += d));
	const done = new Promise<void>((resolve, reject) => {
		ff.on('error', reject);
		ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${stderr.trim().split('\n').pop() ?? code}`))));
	});

	let received = 0;
	let lastSave = 0;
	const src = Readable.fromWeb(res.body as never);
	src.on('data', (chunk: Buffer) => {
		received += chunk.length;
		// Downloading is ~80% of the work for copies; the rest is muxing/encoding.
		job.progress = Math.min(0.8, (received / estimate) * 0.8);
		if (Date.now() - lastSave > 1000) {
			lastSave = Date.now();
			void save();
		}
	});
	src.pipe(ff.stdin);
	ff.stdin.on('error', () => {}); // ffmpeg may exit early; reported via close code
	await done;
	if (received === 0) throw new Error('No recording in that time range');
	const st = await stat(out);
	Object.assign(job, { status: 'ready', progress: 1, bytes: st.size });
	await save();
	await posterFor(job).catch(() => null); // a missing poster is regenerated on first view
}

/** JPEG poster from the middle of the clip (where the motion usually is); made once, then cached. */
export async function posterFor(job: ExportJob): Promise<string> {
	const mp4 = exportPath(job);
	if (!mp4 || job.status !== 'ready') throw new Error('Not ready');
	const jpg = mp4.replace(/\.mp4$/, '.jpg');
	if (await stat(jpg).catch(() => null)) return jpg;
	const tmp = jpg + '.tmp.jpg';
	await new Promise<void>((resolve, reject) => {
		const ff = spawn(config.ffmpeg, [
			'-hide_banner', '-loglevel', 'error',
			'-ss', String(Math.max(0, job.seconds / 2)), '-i', mp4,
			'-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4',
			'-y', tmp
		]);
		ff.on('error', reject);
		ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg poster failed (${code})`))));
	});
	await rename(tmp, jpg);
	return jpg;
}

export async function deleteExport(id: string) {
	const all = await load();
	const i = all.findIndex((j) => j.id === id);
	if (i < 0) return false;
	const p = exportPath(all[i]);
	if (p && existsSync(p)) await rm(p, { force: true });
	if (p) await rm(p.replace(/\.mp4$/, '.jpg'), { force: true });
	all.splice(i, 1);
	await save();
	return true;
}


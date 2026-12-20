import { dayStart, formatNvr, parseNvr, type NvrTime } from './time.ts';

/** One recording file as returned by mediaFileFind (only the fields we use). */
export interface RecordingFile {
	StartTime: NvrTime;
	EndTime: NvrTime;
	Flags?: string[] | null;
	Events?: string[] | null;
	Length?: number;
}

export interface MotionEvent {
	start: NvrTime;
	end: NvrTime;
	seconds: number;
	type: 'motion' | 'other';
	label: string;
}

/**
 * Bin level for the activity strip:
 *  -2 = future (after "now"), -1 = no recording, 0 = recorded with no motion,
 *  1..5 = seconds of motion: <10, <30, <60, <180, >=180
 */
export type BinLevel = -2 | -1 | 0 | 1 | 2 | 3 | 4 | 5;

export const BIN_MINUTES = 15;
export const BINS_PER_DAY = (24 * 60) / BIN_MINUTES;
const BIN_MS = BIN_MINUTES * 60_000;

export function levelFor(seconds: number): BinLevel {
	if (seconds <= 0) return 0;
	if (seconds < 10) return 1;
	if (seconds < 30) return 2;
	if (seconds < 60) return 3;
	if (seconds < 180) return 4;
	return 5;
}

function overlap(a0: number, a1: number, b0: number, b1: number) {
	return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

const isMotionFile = (f: RecordingFile) =>
	(f.Events ?? []).some((e) => /motion|smartmotion|crossline|crossregion/i.test(e)) ||
	((f.Flags ?? []).includes('Event') && !(f.Events && f.Events.length));

/** Merge event files that touch or nearly touch (gap <= 2 s) into one event. */
export function eventsFrom(files: RecordingFile[]): MotionEvent[] {
	const evs = files
		.filter(isMotionFile)
		.map((f) => ({ s: parseNvr(f.StartTime), e: parseNvr(f.EndTime), label: (f.Events ?? ['Motion'])[0] }))
		.sort((a, b) => a.s - b.s);
	const out: { s: number; e: number; label: string }[] = [];
	for (const ev of evs) {
		const last = out[out.length - 1];
		if (last && ev.s - last.e <= 2000) last.e = Math.max(last.e, ev.e);
		else out.push({ ...ev });
	}
	return out.map((x) => ({
		start: formatNvr(x.s),
		end: formatNvr(x.e),
		seconds: (x.e - x.s) / 1000,
		type: 'motion',
		label: /motion/i.test(x.label) ? 'Motion' : x.label
	}));
}

/** Compute the per-bin levels for one camera and one day. */
export function binsFor(day: string, files: RecordingFile[], now: NvrTime): BinLevel[] {
	const d0 = dayStart(day);
	const nowMs = parseNvr(now);
	const spans = files.map((f) => [parseNvr(f.StartTime), parseNvr(f.EndTime)] as const);
	const events = eventsFrom(files).map((e) => [parseNvr(e.start), parseNvr(e.end)] as const);
	const bins: BinLevel[] = [];
	for (let i = 0; i < BINS_PER_DAY; i++) {
		const b0 = d0 + i * BIN_MS;
		const b1 = b0 + BIN_MS;
		if (b0 >= nowMs) {
			bins.push(-2);
			continue;
		}
		const end = Math.min(b1, nowMs);
		const covered = spans.reduce((acc, [s, e]) => acc + overlap(b0, end, s, e), 0);
		const motion = events.reduce((acc, [s, e]) => acc + overlap(b0, end, s, e), 0) / 1000;
		if (motion > 0) bins.push(levelFor(motion));
		else if (covered < (end - b0) * 0.5) bins.push(-1);
		else bins.push(0);
	}
	return bins;
}

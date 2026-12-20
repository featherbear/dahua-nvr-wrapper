/**
 * NVR times are wall-clock strings in the NVR's own timezone ("YYYY-MM-DD HH:MM:SS").
 * We never convert them to the browser's timezone: they are parsed as if UTC so that
 * arithmetic is exact and formatting round-trips to the same wall-clock text.
 */

export type NvrTime = string;

const RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;

export function parseNvr(t: NvrTime): number {
	const m = RE.exec(t);
	if (!m) throw new Error(`Bad NVR time: ${t}`);
	return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

const p2 = (n: number) => String(n).padStart(2, '0');

export function formatNvr(ms: number): NvrTime {
	const d = new Date(ms);
	return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
}

/** "YYYY-MM-DD" of an NVR time or ms value */
export function dayOf(t: NvrTime | number): string {
	return (typeof t === 'number' ? formatNvr(t) : t).slice(0, 10);
}

export function dayStart(day: string): number {
	return parseNvr(`${day} 00:00:00`);
}

export function addDays(day: string, n: number): string {
	return dayOf(dayStart(day) + n * 86_400_000);
}

/** HH:MM:SS */
export function clock(t: NvrTime | number): string {
	return (typeof t === 'number' ? formatNvr(t) : t).slice(11, 19);
}

/** HH:MM */
export function clockShort(t: NvrTime | number): string {
	return clock(t).slice(0, 5);
}

/** RTSP playback format YYYY_MM_DD_HH_MM_SS */
export function rtspTime(ms: number): string {
	return formatNvr(ms).replace(/[-: ]/g, '_');
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sun 13 Dec 2026" */
export function longDay(day: string): string {
	const d = new Date(dayStart(day));
	return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "Sun 13 Dec" */
export function shortDay(day: string): string {
	return longDay(day).slice(0, -5);
}

/** "20 s", "1 m 4 s", "2 h 3 m" */
export function duration(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	if (s < 60) return `${s} s`;
	if (s < 3600) {
		const m = Math.floor(s / 60);
		const r = s % 60;
		return r ? `${m} m ${r} s` : `${m} m`;
	}
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	return m ? `${h} h ${m} m` : `${h} h`;
}

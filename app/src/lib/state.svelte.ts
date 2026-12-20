import type { BinLevel, MotionEvent } from './activity.ts';
import { dayOf, formatNvr, parseNvr } from './time.ts';

export interface CameraActivity {
	channel: number;
	bins: BinLevel[];
	events: MotionEvent[];
}

/** Activity for one day plus a ticking NVR clock (NVR wall time, offset from the browser clock). */
export class Activity {
	date = $state<string | null>(null);
	cameras = $state<CameraActivity[]>([]);
	loading = $state(false);
	/** true once the NVR clock offset is known; before that no clock is shown */
	synced = $state(false);
	error = $state<string | null>(null);
	private offset = 0; // nvr ms - browser ms
	nowMs = $state(Date.now());
	private timer: ReturnType<typeof setInterval> | null = null;
	private refresh: ReturnType<typeof setInterval> | null = null;

	get now() {
		return formatNvr(this.nowMs);
	}
	get today() {
		return dayOf(this.nowMs);
	}

	byChannel(ch: number) {
		return this.cameras.find((c) => c.channel === ch);
	}

	async load(date?: string) {
		this.loading = true;
		try {
			const res = await fetch(`/api/activity${date ? `?date=${date}` : ''}`);
			if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
			const data = (await res.json()) as { date: string; now: string; cameras: CameraActivity[] };
			this.offset = parseNvr(data.now) - Date.now();
			this.nowMs = Date.now() + this.offset;
			this.synced = true;
			this.date = data.date;
			this.cameras = data.cameras;
			this.error = null;
		} catch (e) {
			this.error = (e as Error).message;
		} finally {
			this.loading = false;
		}
	}

	start(date?: string) {
		void this.load(date);
		this.timer ??= setInterval(() => (this.nowMs = Date.now() + this.offset), 1000);
		this.refresh ??= setInterval(() => {
			if (this.date === this.today) void this.load(this.date);
		}, 60_000);
	}

	stop() {
		if (this.timer) clearInterval(this.timer);
		if (this.refresh) clearInterval(this.refresh);
		this.timer = this.refresh = null;
	}
}

/** Reactive matchMedia; SSR renders the desktop layout. */
export class Media {
	matches = $state(false);
	constructor(query: string) {
		if (typeof window === 'undefined') return;
		const mq = window.matchMedia(query);
		this.matches = mq.matches;
		mq.addEventListener('change', (e) => (this.matches = e.matches));
	}
}

/** Per-viewer preference: always serve H.264 (compatibility mode). */
export const prefs = $state({ forceH264: false });
if (typeof localStorage !== 'undefined') {
	try {
		prefs.forceH264 = localStorage.getItem('forceH264') === '1';
	} catch {
		/* storage unavailable */
	}
}
export function setForceH264(v: boolean) {
	prefs.forceH264 = v;
	try {
		localStorage.setItem('forceH264', v ? '1' : '0');
	} catch {
		/* ignore */
	}
}

/** App-wide activity store (client only; started from the layout). */
export const activity = new Activity();

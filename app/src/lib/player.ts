// Client-only: defines <cam-stream>, a thin extension of go2rtc's VideoRTC player.
// - mode is MSE first (native H.265 where the browser supports it), HLS for older iPhones
// - forceH264 hides H.265 from the codec offer, so go2rtc serves its ffmpeg H.264 source
// - emits `codec`, `streamerror`, `wsopen`, `wsclose` events for honest status display

export function definePlayer() {
	if (typeof window === 'undefined' || customElements.get('cam-stream')) return Promise.resolve();
	return import('./vendor/video-rtc.js').then(({ VideoRTC }) => {
		if (customElements.get('cam-stream')) return;
		class CamStream extends VideoRTC {
			forceH264 = false;
			constructor() {
				super();
				this.mode = 'mse,hls';
				this.media = 'video';
			}
			codecs(isSupported: (t: string) => boolean): string {
				const all: string = super.codecs(isSupported);
				if (!this.forceH264) return all;
				return all
					.split(',')
					.filter((c) => !/^(hvc1|hev1)/.test(c))
					.join();
			}
			oninit() {
				super.oninit();
				const v = this.video as HTMLVideoElement;
				v.controls = false;
				v.muted = true;
				v.style.objectFit = 'contain';
				v.style.background = 'transparent';
			}
			onopen() {
				const r = super.onopen();
				this.onmessage['cam'] = (msg: { type: string; value: string }) => {
					if (msg.type === 'mse' || msg.type === 'hls' || msg.type === 'mp4') {
						this.dispatchEvent(new CustomEvent('codec', { detail: msg.value }));
					} else if (msg.type === 'error') {
						this.dispatchEvent(new CustomEvent('streamerror', { detail: msg.value }));
					}
				};
				this.dispatchEvent(new Event('wsopen'));
				return r;
			}
			onclose() {
				this.dispatchEvent(new Event('wsclose'));
				return super.onclose();
			}
		}
		customElements.define('cam-stream', CamStream);
	});
}

/** 'hvc1…' -> 'H.265', 'avc1…' -> 'H.264' from an MSE mime string or HLS playlist */
export function deliveredCodec(value: string): 'H.265' | 'H.264' | null {
	if (/hvc1|hev1/.test(value)) return 'H.265';
	if (/avc1/.test(value)) return 'H.264';
	return null;
}

// ---- live stream pool ----
// Changing page unmounts every tile. Rather than closing their connections, live players are
// parked here for a while; a tile on the next page that wants the same stream adopts the player,
// already connected and buffered, instead of reconnecting. Replay players are never parked: each
// one is a playback session that the page closes on the NVR.

export type PooledStream = HTMLElement & {
	src: string;
	forceH264: boolean;
	video: HTMLVideoElement | null;
	DISCONNECT_TIMEOUT: number;
	/** last delivered codec, so an adopting tile can label it straight away */
	delivered?: 'H.265' | 'H.264' | null;
	poolKey?: string;
};

/** how long a parked live stream stays connected (it keeps using bandwidth meanwhile) */
const PARK_MS = 60_000;
const MAX_PARKED = 8;
const parked = new Map<string, { node: PooledStream; timer: ReturnType<typeof setTimeout> }>();

export const poolKey = (url: string, forceH264: boolean) => `${url}|${forceH264 ? 'h264' : 'auto'}`;

/** Detach a live player but keep its connection open for PARK_MS. */
export function park(node: PooledStream) {
	const key = node.poolKey;
	if (!key || parked.has(key)) return void node.remove();
	if (parked.size >= MAX_PARKED) {
		const [oldest] = parked.keys();
		drop(oldest, true);
	}
	// VideoRTC closes the socket this long after the element leaves the page
	node.DISCONNECT_TIMEOUT = PARK_MS;
	node.remove();
	parked.set(key, { node, timer: setTimeout(() => drop(key, false), PARK_MS + 1_000) });
}

function drop(key: string, closeNow: boolean) {
	const p = parked.get(key);
	if (!p) return;
	clearTimeout(p.timer);
	parked.delete(key);
	if (closeNow) (p.node as unknown as { ondisconnect(): void }).ondisconnect();
}

/** Take a parked player for this stream, if there is one. */
export function adopt(key: string): PooledStream | null {
	const p = parked.get(key);
	if (!p) return null;
	clearTimeout(p.timer);
	parked.delete(key);
	p.node.DISCONNECT_TIMEOUT = 5_000;
	return p.node;
}

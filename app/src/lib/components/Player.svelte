<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { adopt, definePlayer, deliveredCodec, park, poolKey, type PooledStream } from '#lib/player.ts';
	import { clock, dayOf, shortDay } from '#lib/time.ts';
	import { prefs } from '#lib/state.svelte.ts';

	interface Props {
		stream: string | null;
		base: string;
		kind: 'live' | 'replay';
		name: string;
		/** stream description, e.g. "SUB 704×576" */
		res: string;
		/** codec the camera actually encodes, e.g. "H.265" */
		sourceCodec: string;
		/** live: current NVR time; replay: playback start (ms, NVR wall time) */
		timeMs: number;
		/** lg: stage, sm: grid tile, xs: thumbnail (name and live dot only) */
		size?: 'lg' | 'sm' | 'xs';
		/** replay only: current position, NVR wall time ms */
		positionMs?: number;
		paused?: boolean;
		/** true while frames are playing (bindable, for synced replay) */
		playing?: boolean;
		children?: import('svelte').Snippet;
	}

	let {
		stream,
		base,
		kind,
		name,
		res,
		sourceCodec,
		timeMs,
		size = 'sm',
		positionMs = $bindable(0),
		paused = $bindable(false),
		playing = $bindable(false),
		children
	}: Props = $props();

	let host: HTMLDivElement;
	type CamStream = PooledStream & { syncHold: boolean };
	let el = null as CamStream | null;
	let status = $state<'connecting' | 'playing' | 'buffering' | 'reconnecting' | 'error'>('connecting');
	let errorText = $state('');
	let delivered = $state<'H.265' | 'H.264' | null>(null);
	let lastFrameMs = $state<number | null>(null);
	let ready = $state(false);
	let attempt = $state(0);

	/** Plain-language reason for a go2rtc/ffmpeg error; the raw text stays in a tooltip. */
	const friendly = (raw: string) =>
		/connection reset|i\/o timeout|EOF|refused/i.test(raw)
			? 'The NVR is busy or unreachable. It allows only a few replays at once.'
			: /404/.test(raw)
				? 'No recording at this time.'
				: "The video couldn't start.";

	const source = $derived(/265|hevc/i.test(sourceCodec) ? 'H.265' : 'H.264');
	const converted = $derived(delivered === 'H.264' && source === 'H.265');
	const shownMs = $derived(kind === 'live' ? timeMs : positionMs || timeMs);

	onMount(() => {
		void definePlayer().then(() => (ready = true));
		return () => {
			if (pending) retire(pending, false);
			if (pendingTimer) clearTimeout(pendingTimer);
			if (el) retire(el, true);
			el = null;
		};
	});

	// Props passed from page data are getters on the parent's `data`; after any navigation that
	// object is new even when nothing changed. Deriveds compare by value, so the player below is
	// only recreated when the stream really changes, not when another tile is clicked.
	const src = $derived(stream);
	const wsBase = $derived(base);
	const isReplay = $derived(kind === 'replay');
	const isPaused = $derived(paused);

	// ---- stream changes hand over seamlessly ----
	// When the stream changes while a picture is showing (Live: a tile swaps main/sub; Review: a
	// seek), the new player starts hidden underneath and replaces the old one only once it is
	// actually playing. Until then the old picture stays up instead of "Connecting…".
	let pending: CamStream | null = null;
	let pendingTimer: ReturnType<typeof setTimeout> | null = null;
	let swapping = $state(false);
	/** this tile's event listeners on each element, removed when the element leaves the tile */
	const listeners = new Map<CamStream, AbortController>();

	/** Take an element off this tile: live players that were playing are parked for reuse. */
	function retire(node: CamStream, keep: boolean) {
		listeners.get(node)?.abort();
		listeners.delete(node);
		if (keep && node.poolKey && !node.video?.error && node.video?.readyState) park(node);
		else node.remove();
	}

	function promote(node: CamStream) {
		if (pending !== node) return;
		if (pendingTimer) clearTimeout(pendingTimer);
		pendingTimer = null;
		if (el) retire(el, true);
		el = node;
		pending = null;
		swapping = false;
		node.classList.remove('incoming');
		delivered = node.delivered ?? null;
	}

	$effect(() => {
		if (!ready) return;
		const s = src;
		const force = prefs.forceH264;
		void attempt; // Retry re-runs this effect

		// a newer change supersedes an unfinished handover
		if (pending) {
			retire(pending, false);
			pending = null;
			if (pendingTimer) clearTimeout(pendingTimer);
			pendingTimer = null;
		}
		if (isPaused && el?.video?.videoWidth) freeze(el.video);
		if (!s) {
			if (el) retire(el, true);
			el = null;
			swapping = false;
			delivered = null;
			return;
		}

		const url = `${wsBase}/api/ws?src=${encodeURIComponent(s)}`;
		const key = isReplay ? undefined : poolKey(url, force);
		// a live stream another page left running: it is already connected, so show it straight away
		const reused = key ? (adopt(key) as CamStream | null) : null;
		const node = reused ?? (document.createElement('cam-stream') as CamStream);
		node.forceH264 = force;
		node.syncHold = isReplay;
		node.poolKey = key;
		const mine = () => node === el;
		const ctl = new AbortController();
		listeners.set(node, ctl);
		const signal = ctl.signal;

		node.addEventListener('codec', (e) => {
			const c = deliveredCodec((e as CustomEvent<string>).detail);
			node.delivered = c;
			if (mine()) delivered = c;
		}, { signal });
		node.addEventListener('streamerror', (e) => {
			promote(node); // a failed replacement must show its error, not hide behind the old picture
			if (!mine()) return;
			status = 'error';
			errorText = String((e as CustomEvent<string>).detail);
		}, { signal });
		node.addEventListener('wsclose', () => {
			// the outgoing player's socket closing during a handover is expected
			if (mine() && !pending && status !== 'error') status = 'reconnecting';
		}, { signal });

		const handover = untrack(() => !!el && status === 'playing' && !isPaused);
		if (reused) {
			if (el) retire(el, true);
			el = node;
			delivered = node.delivered ?? null;
			swapping = false;
			status = node.video?.readyState ? 'playing' : 'connecting';
		} else if (handover) {
			node.classList.add('incoming');
			pending = node;
			swapping = true;
			// don't hold the old picture forever: after 20 s show the new player's real state
			pendingTimer = setTimeout(() => {
				promote(node);
				if (mine() && untrack(() => status) === 'playing') status = 'connecting';
			}, 20_000);
		} else {
			el?.remove();
			el = node;
			delivered = null;
			status = 'connecting';
		}
		host.appendChild(node);
		if (!reused) node.src = url;

		const v = node.video;
		if (v) {
			v.addEventListener('playing', () => {
				promote(node);
				if (!mine()) return;
				status = 'playing';
				frozen = false;
			}, { signal });
			v.addEventListener('waiting', () => {
				if (mine() && !pending) status = status === 'playing' ? 'buffering' : status;
			}, { signal });
			v.addEventListener('timeupdate', () => {
				if (!mine()) return;
				lastFrameMs = kind === 'live' ? timeMs : null;
				if (kind === 'replay') positionMs = timeMs + v.currentTime * 1000;
			}, { signal });
		}
	});

	// The quality label follows the picture: during a handover it keeps describing the old stream.
	let shownRes = $state(untrack(() => res));
	$effect(() => {
		const r = res;
		if (!swapping) shownRes = r;
	});

	$effect(() => {
		playing = status === 'playing';
	});

	/** Synced replay: pause this tile for `ms` so slower tiles catch up. Data keeps buffering meanwhile. */
	let holdTimer: ReturnType<typeof setTimeout> | null = null;
	export function hold(ms: number) {
		const v = el?.video;
		if (!v || holdTimer) return;
		v.pause();
		holdTimer = setTimeout(() => {
			holdTimer = null;
			if (!paused) void v.play().catch(() => {});
		}, ms);
	}
	export const holding = () => holdTimer !== null;

	// Paused replay: the stream is stopped, so keep its last frame on screen.
	let canvas: HTMLCanvasElement;
	let frozen = $state(false);
	function freeze(v: HTMLVideoElement) {
		canvas.width = v.videoWidth;
		canvas.height = v.videoHeight;
		canvas.getContext('2d')?.drawImage(v, 0, 0);
		frozen = true;
	}
</script>

<div class="player {size}" class:live={kind === 'live'}>
	<div class="media" bind:this={host}></div>
	<canvas bind:this={canvas} class:on={frozen} aria-hidden="true"></canvas>

	{#if status !== 'playing' && !(paused && frozen)}
		<div class="state" class:warn={status === 'reconnecting' || status === 'buffering'} class:err={status === 'error'}>
			{#if status === 'connecting'}
				Connecting…
			{:else if status === 'buffering'}
				Buffering…
			{:else if status === 'reconnecting'}
				Reconnecting…{#if lastFrameMs}<br />last frame {clock(lastFrameMs)}{/if}
			{:else}
				<span title={errorText}>{friendly(errorText)}</span>
				<button class="btn sm ghost retry" onclick={() => attempt++}>Retry</button>
			{/if}
		</div>
	{/if}

	{#if size === 'xs'}
		{#if kind === 'live' && status === 'playing'}<i class="ldot" aria-label="live"></i>{/if}
	{:else}
		<div class="stamp">
			{#if kind === 'live'}
				<b class="lv">LIVE</b><span>{shownMs ? clock(shownMs) : '--:--:--'}</span>
			{:else}
				<b class="rp">{paused ? 'PAUSED' : 'REPLAY'}</b><span
					title={converted ? 'Converted replay can start 1 to 2 s later than shown, so this time is approximate' : undefined}
					>{converted ? '≈ ' : ''}{size === 'lg' ? `${shortDay(dayOf(shownMs))} ${clock(shownMs)}` : clock(shownMs)}</span>
			{/if}
		</div>
		<span class="res" class:conv={converted}>
			{#if converted}H.264 conv.{:else}{shownRes} {delivered ?? source}{/if}
		</span>
	{/if}
	<span class="name">{name}</span>
	{#if children}<div class="actions">{@render children()}</div>{/if}
</div>

<style>
	.player {
		position: relative;
		background: var(--g0);
		border-radius: 4px;
		overflow: hidden;
		width: 100%;
		height: 100%;
	}
	.media {
		position: absolute;
		inset: 0;
	}
	.media :global(cam-stream) {
		display: block;
		width: 100%;
		height: 100%;
	}
	/* the replacement stream loads underneath, invisible, until it is playing */
	.media :global(cam-stream.incoming) {
		position: absolute;
		inset: 0;
		opacity: 0;
		pointer-events: none;
	}
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: none;
	}
	canvas.on {
		display: block;
	}
	.state {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		text-align: center;
		font-size: 13px;
		color: var(--g5);
		pointer-events: none;
	}
	.state.warn {
		color: var(--warn);
	}
	.state.err {
		color: var(--err);
		align-content: center;
		gap: 10px;
		padding: 12px;
		font-size: 13px;
	}
	.retry {
		pointer-events: auto;
		justify-self: center;
	}
	.xs .retry {
		padding: 4px 8px;
		font-size: 12px;
	}
	.stamp {
		position: absolute;
		left: 16px;
		top: 16px;
		display: flex;
		border-radius: 5px;
		overflow: hidden;
		font-weight: 600;
	}
	.stamp b {
		/* stretched to the taller time beside it, so centre the label text in that height */
		display: flex;
		align-items: center;
		padding: 7px 10px;
		font-size: 12px;
		line-height: 1;
		letter-spacing: 0.06em;
	}
	.stamp b.lv {
		background: var(--live);
		color: #fff;
	}
	.stamp b.rp {
		background: var(--replay);
		color: #14181c;
	}
	.stamp span {
		background: rgba(14, 17, 20, 0.88);
		padding: 7px 12px;
		font-size: 17px;
	}
	.res {
		position: absolute;
		right: 14px;
		top: 16px;
		font-size: 12px;
		color: var(--g7);
		background: rgba(14, 17, 20, 0.88);
		padding: 6px 9px;
		border-radius: 5px;
	}
	.res.conv {
		color: var(--r3);
	}
	.name {
		position: absolute;
		left: 16px;
		bottom: 14px;
		font-size: 20px;
		font-weight: 700;
		text-shadow: 0 1px 6px rgba(0, 0, 0, 0.6);
	}
	.actions {
		position: absolute;
		right: 14px;
		bottom: 14px;
		display: flex;
		gap: 6px;
	}
	.sm .stamp {
		left: 10px;
		top: 10px;
	}
	.sm .stamp b {
		padding: 4px 7px;
		font-size: 11px;
	}
	.sm .stamp span {
		padding: 4px 8px;
		font-size: 12.5px;
	}
	.sm .res {
		right: 9px;
		top: 10px;
		padding: 4px 7px;
	}
	.xs .state {
		font-size: 11px;
	}
	.xs .name {
		left: 8px;
		bottom: 6px;
		font-size: 12.5px;
	}
	.ldot {
		position: absolute;
		right: 7px;
		top: 7px;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--live);
	}
	.sm .name {
		left: 10px;
		bottom: 9px;
		font-size: 14px;
	}
</style>

<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import Player from './Player.svelte';
	import { formatNvr } from '#lib/time.ts';

	interface Props {
		channel: number;
		name: string;
		res: string;
		codec: string;
		base: string;
		/** NVR wall time to start from (ms); changing it restarts playback */
		startMs: number;
		paused: boolean;
		size?: 'lg' | 'sm' | 'xs';
		positionMs?: number;
		playing?: boolean;
	}
	let { channel, name, res, codec, base, startMs, paused, size = 'sm', positionMs = $bindable(0), playing = $bindable(false) }: Props = $props();

	let stream = $state<string | null>(null);
	let error = $state<string | null>(null);
	let player: ReturnType<typeof Player> | undefined = $state();
	let reqId = 0;

	function stop(name: string | null) {
		if (name) void fetch(`/api/playback?stream=${name}`, { method: 'DELETE', keepalive: true });
	}

	// Compare by value: props from page data change identity on every navigation (see Player).
	const chan = $derived(channel);
	const start = $derived(startMs);
	const isPaused = $derived(paused);

	// One NVR playback session per (channel, start). Debounced so scrubbing doesn't open dozens.
	$effect(() => {
		const ms = start;
		const ch = chan;
		if (isPaused) return;
		const id = ++reqId;
		// untracked: writing a bound prop reads the parent's binding, which would make this effect
		// (and the NVR session) restart whenever the parent's data object is replaced
		untrack(() => {
			positionMs = ms;
			error = null;
		});
		const t = setTimeout(async () => {
			try {
				const r = await fetch('/api/playback', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ channel: ch, start: formatNvr(ms) })
				});
				if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? `HTTP ${r.status}`);
				const { stream: s } = (await r.json()) as { stream: string };
				if (id !== reqId) return stop(s);
				stream = s;
			} catch (e) {
				if (id === reqId) error = (e as Error).message;
			}
		}, 200);
		return () => {
			clearTimeout(t);
			const old = stream;
			stream = null;
			stop(old);
		};
	});
	onDestroy(() => stop(stream));

	export function hold(ms: number) {
		player?.hold(ms);
	}
	export const holding = () => player?.holding() ?? false;
</script>

<Player bind:this={player} {stream} {base} kind="replay" {name} {res} sourceCodec={codec} timeMs={startMs} {size} {paused} bind:positionMs bind:playing />
{#if error}<p class="serr err" role="alert">Couldn't start playback: {error}</p>{/if}

<style>
	.serr {
		position: absolute;
		left: 12px;
		right: 12px;
		bottom: 44px;
		font-size: 13px;
		background: rgba(14, 17, 20, 0.88);
		padding: 6px 9px;
		border-radius: 5px;
	}
</style>

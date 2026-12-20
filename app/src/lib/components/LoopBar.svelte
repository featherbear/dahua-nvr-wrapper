<script lang="ts">
	import { levelFor, type MotionEvent } from '#lib/activity.ts';
	import { clock, clockShort, duration, parseNvr } from '#lib/time.ts';

	interface Props {
		from: number;
		to: number;
		events: MotionEvent[];
		positionMs: number;
		selection: { start: number; end: number } | null;
		paused: boolean;
		loopHours: number;
		/** main stream bitrate for the size estimate */
		kbps: number;
		maxSeconds: number;
		exportId: string;
		compact?: boolean;
		onprev: () => void;
		onnext: () => void;
		ontoggle: () => void;
		onseek: (ms: number) => void;
		onloop: (hours: number) => void;
		onexport: () => void;
		/** extra controls after the loop-length switch (desktop) */
		extra?: import('svelte').Snippet;
	}
	let { from, to, events, positionMs, selection, paused, loopHours, kbps, maxSeconds, exportId, compact = false, extra, onprev, onnext, ontoggle, onseek, onloop, onexport }: Props = $props();

	const span = $derived(Math.max(1, to - from));
	const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - from) / span) * 100));
	const ticks = $derived(Array.from({ length: 5 }, (_, i) => from + (span * i) / 4));
	const selSeconds = $derived(selection ? (selection.end - selection.start) / 1000 : 0);
	const mb = $derived((selSeconds * (kbps || 4096)) / 8 / 1024);
	const tooLong = $derived(selSeconds > maxSeconds);

	let track: HTMLDivElement;
	function seekFrom(e: PointerEvent) {
		const r = track.getBoundingClientRect();
		onseek(from + ((e.clientX - r.left) / r.width) * span);
	}
	function key(e: KeyboardEvent) {
		const step = e.shiftKey ? 60_000 : 10_000;
		if (e.key === 'ArrowLeft') onseek(positionMs - step);
		else if (e.key === 'ArrowRight') onseek(positionMs + step);
		else return;
		e.preventDefault();
	}
</script>

<div class="loop" class:compact class:x={!!extra && !compact}>
	<div class="ctrls">
		<button class="ib" onclick={onprev} aria-label="Previous event" title="Previous event">
			<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 3v10M13 3 6 8l7 5z" /></svg>
		</button>
		<button class="ib p" onclick={ontoggle} aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play' : 'Pause'}>
			{#if paused}
				<svg width="16" height="16" viewBox="0 0 16 16"><path d="M4.5 3v10l8-5z" fill="currentColor" /></svg>
			{:else}
				<svg width="16" height="16" viewBox="0 0 16 16"><rect x="4" y="3" width="2.6" height="10" fill="currentColor" /><rect x="9.4" y="3" width="2.6" height="10" fill="currentColor" /></svg>
			{/if}
		</button>
		<button class="ib" onclick={onnext} aria-label="Next event" title="Next event">
			<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M13 3v10M3 3l7 5-7 5z" /></svg>
		</button>
	</div>
	<div class="seg" role="group" aria-label="Loop length">
		{#each [1, 3, 24] as h (h)}
			<button aria-pressed={loopHours === h} onclick={() => onloop(h)}>{h === 1 && !compact ? 'Loop 1 h' : `${h} h`}</button>
		{/each}
	</div>
	{#if extra && !compact}{@render extra()}{/if}
	<div
		class="track"
		bind:this={track}
		role="slider"
		tabindex="0"
		aria-label="Playback position"
		aria-valuemin={from}
		aria-valuemax={to}
		aria-valuenow={positionMs}
		aria-valuetext={clock(positionMs)}
		onpointerdown={seekFrom}
		onkeydown={key}
	>
		<div class="base"></div>
		{#each events as e (e.start)}
			{@const a = parseNvr(e.start)}
			{@const b = parseNvr(e.end)}
			{#if b >= from && a <= to}
				<div class="e lv-{levelFor(e.seconds)}" style="left:{pct(a)}%;width:max(3px,{pct(b) - pct(a)}%)"></div>
			{/if}
		{/each}
		{#if selection}
			<div class="selr" style="left:{pct(selection.start)}%;width:max(4px,{pct(selection.end) - pct(selection.start)}%)"></div>
		{/if}
		<div class="pos" style="left:{pct(positionMs)}%"></div>
		{#if !compact}
			{#each ticks as t, i (i)}
				<span class="tick" style="left:{(i / 4) * 100}%"></span>
				<span class="tt" class:first={i === 0} class:last={i === 4} style={i > 0 && i < 4 ? `left:${i * 25}%` : undefined}>{clockShort(t)}</span>
			{/each}
		{/if}
	</div>
	{#if !compact}
		<div class="tot">
			{#if selection}
				<p>
					<strong>{clock(selection.start)} – {clock(selection.end)}. {duration(selSeconds)}</strong><br />
					<span class:err={tooLong}>≈ {mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB, limit {duration(maxSeconds)}</span>
				</p>
			{/if}
			<button class="btn" onclick={onexport} disabled={!selection}>Export as {exportId}</button>
		</div>
	{/if}
</div>

<style>
	.loop {
		background: var(--g0);
		border-radius: 6px;
		padding: 12px 14px;
		display: grid;
		grid-template-columns: auto auto 1fr auto;
		gap: 14px;
		align-items: center;
	}
	.loop.x {
		grid-template-columns: auto auto auto 1fr auto;
	}
	.loop.compact {
		grid-template-columns: auto 1fr auto;
		border-radius: 0;
		gap: 10px;
		padding: 10px 16px;
	}
	.compact .seg {
		order: 3;
	}
	.compact .track {
		grid-column: 1 / -1;
		order: 4;
		height: 30px;
	}
	.ctrls {
		display: flex;
		gap: 4px;
	}
	.track {
		position: relative;
		height: 50px;
		cursor: pointer;
		touch-action: none;
		border-radius: 2px;
	}
	.base {
		position: absolute;
		left: 0;
		right: 0;
		top: 8px;
		height: 12px;
		background: var(--r0);
		border-radius: 2px;
	}
	.e {
		position: absolute;
		top: 8px;
		height: 12px;
	}
	.pos {
		position: absolute;
		top: 2px;
		height: 24px;
		width: 2px;
		margin-left: -1px;
		background: var(--g9);
		pointer-events: none;
	}
	.selr {
		position: absolute;
		top: 4px;
		height: 20px;
		box-shadow: 0 0 0 2px var(--g9);
		border-radius: 2px;
		pointer-events: none;
	}
	.tick {
		position: absolute;
		bottom: 0;
		width: 1px;
		height: 6px;
		background: var(--g3);
	}
	.tt {
		position: absolute;
		bottom: 7px;
		font-size: 12px;
		line-height: 1;
		color: var(--g5);
		transform: translateX(-50%);
		pointer-events: none;
	}
	.tt.first {
		left: 0;
		transform: none;
	}
	.tt.last {
		right: 0;
		transform: none;
	}
	.tot {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.tot p {
		font-size: 12.5px;
		color: var(--g7);
		line-height: 1.35;
		text-align: right;
	}
	.tot strong {
		color: var(--g9);
		font-weight: 600;
	}
</style>

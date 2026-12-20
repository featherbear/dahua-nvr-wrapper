<script lang="ts">
	import type { BinLevel } from '#lib/activity.ts';
	import { BIN_MINUTES, BINS_PER_DAY } from '#lib/activity.ts';

	interface Props {
		bins: BinLevel[];
		/** fraction of the day for the "now" or "position" marker (0..1) */
		marker?: number | null;
		label: string;
		/** minute of the day picked (0..1439); a click or the end of a drag */
		onpick?: (minute: number) => void;
	}
	let { bins, marker = null, label, onpick }: Props = $props();

	const p2 = (n: number) => String(n).padStart(2, '0');
	const hhmm = (minute: number) => `${p2(Math.floor(minute / 60))}:${p2(minute % 60)}`;
	const describe = (l: BinLevel) =>
		l === -2 ? 'not yet' : l === -1 ? 'no recording' : l === 0 ? 'no motion' : ['', 'under 10 s', 'under 30 s', 'under 1 min', 'under 3 min', '3 min or more'][l] + ' of motion';

	// ---- live readout while hovering or dragging ----
	let el: HTMLDivElement;
	let hover = $state<{ x: number; minute: number } | null>(null);
	let dragging = false;
	let width = $state(0);
	let labelWidth = $state(0);

	function at(e: PointerEvent) {
		const r = el.getBoundingClientRect();
		const x = Math.min(Math.max(e.clientX - r.left, 0), r.width - 0.01);
		return { x, minute: Math.floor((x / r.width) * 24 * 60) };
	}
	const binOf = (minute: number) => Math.min(BINS_PER_DAY - 1, Math.floor(minute / BIN_MINUTES));
	const pickable = (minute: number) => !!onpick && bins[binOf(minute)] !== -2;

	function move(e: PointerEvent) {
		hover = at(e);
	}
	function down(e: PointerEvent) {
		if (!onpick || e.button !== 0) return;
		hover = at(e);
		dragging = true;
		el.setPointerCapture(e.pointerId);
		e.preventDefault(); // keep focus/selection from flickering while dragging
	}
	function up(e: PointerEvent) {
		if (!dragging) return;
		dragging = false;
		const h = at(e);
		if (pickable(h.minute)) onpick?.(h.minute);
		if (e.pointerType !== 'mouse') hover = null;
	}
	function leave() {
		if (!dragging) hover = null;
	}

	const level = $derived(hover ? bins[binOf(hover.minute)] : null);
	// keep the label inside the strip
	const labelLeft = $derived.by(() => {
		if (!hover) return 0;
		const half = labelWidth / 2;
		return Math.min(Math.max(hover.x, half), Math.max(half, width - half));
	});
</script>

<div
	class="strip"
	class:pickable={!!onpick}
	role="group"
	aria-label="{label} motion by 15 minutes"
	bind:this={el}
	bind:clientWidth={width}
	onpointermove={move}
	onpointerdown={down}
	onpointerup={up}
	onpointercancel={() => ((dragging = false), (hover = null))}
	onpointerleave={leave}
>
	{#each bins as l, i (i)}
		<!-- keyboard users pick a whole 15 min block; pointer users pick the exact minute (above) -->
		<button
			class="bin lv-{l}"
			tabindex={onpick && l !== -2 ? 0 : -1}
			disabled={l === -2 || !onpick}
			aria-label="{hhmm(i * BIN_MINUTES)} {describe(l)}"
			onclick={(e) => e.detail === 0 && onpick?.(i * BIN_MINUTES)}
		></button>
	{/each}
	{#if marker !== null}<span class="marker" style="left:{marker * 100}%"></span>{/if}
	{#if hover}
		<span class="cursor" style="left:{hover.x}px" aria-hidden="true"></span>
		<span class="readout" style="left:{labelLeft}px" aria-hidden="true" bind:clientWidth={labelWidth}>
			<b>{hhmm(hover.minute)}</b>{#if level !== null}<span>{describe(level)}</span>{/if}
		</span>
	{/if}
</div>

<style>
	.strip {
		position: relative;
		display: flex;
		height: 16px;
		border-radius: 2px;
		/* horizontal drags scrub; vertical swipes still scroll the page on phones */
		touch-action: pan-y;
	}
	.strip.pickable {
		cursor: col-resize;
	}
	.bin {
		flex: 1;
		min-width: 0;
		height: 100%;
		padding: 0;
		border-radius: 0;
		cursor: inherit;
	}
	.bin:disabled {
		cursor: default;
	}
	.bin:focus-visible {
		position: relative;
		z-index: 1;
		outline-offset: 1px;
	}
	.marker,
	.cursor {
		position: absolute;
		top: -3px;
		bottom: -3px;
		width: 2px;
		margin-left: -1px;
		background: var(--g9);
		pointer-events: none;
	}
	.cursor {
		background: var(--r1);
		z-index: 2;
	}
	.readout {
		position: absolute;
		bottom: calc(100% + 6px);
		translate: -50% 0;
		z-index: 3;
		display: flex;
		gap: 6px;
		align-items: baseline;
		white-space: nowrap;
		background: var(--g9);
		color: var(--g0);
		font-size: 12px;
		line-height: 1;
		padding: 5px 7px;
		border-radius: 4px;
		pointer-events: none;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
	}
	.readout b {
		font-weight: 700;
		font-size: 13px;
	}
	.readout span {
		color: var(--g4);
	}
</style>

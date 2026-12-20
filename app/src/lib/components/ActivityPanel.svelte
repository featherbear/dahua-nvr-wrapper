<script lang="ts">
	import Strip from './Strip.svelte';
	import { activity } from '#lib/state.svelte.ts';
	import { clockShort, dayStart, longDay, parseNvr } from '#lib/time.ts';
	import type { Snippet } from 'svelte';

	interface Cam {
		channel: number;
		name: string;
	}
	interface Props {
		cameras: Cam[];
		selected?: number | null;
		/** marker position (NVR ms); defaults to now when viewing today */
		markerMs?: number | null;
		/** per-camera status override, e.g. "reconnecting" */
		status?: Record<number, { text: string; warn?: boolean }>;
		/** NVR wall time picked on a strip (exact minute) */
		onpick?: (channel: number, ms: number) => void;
		title?: string;
		children?: Snippet;
		compact?: boolean;
	}
	let { cameras, selected = null, markerMs = null, status = {}, onpick, title, children, compact = false }: Props = $props();

	const day = $derived(activity.date);
	const isToday = $derived(day === activity.today);
	const marker = $derived.by(() => {
		if (!day) return null;
		const ms = markerMs ?? (isToday ? activity.nowMs : null);
		if (ms === null) return null;
		const f = (ms - dayStart(day)) / 86_400_000;
		return f >= 0 && f <= 1 ? f : null;
	});

	function summary(ch: number) {
		const a = activity.byChannel(ch);
		if (!a) return '';
		const last = a.events.at(-1);
		if (isToday && last && activity.nowMs - parseNvr(last.end) < 90_000) return 'moving now';
		if (last) return `last ${clockShort(last.start)}`;
		return a.bins.some((b) => b === 0) ? 'no motion' : 'no recording';
	}
</script>

<section class="act" class:compact aria-label="Motion activity">
	{#if !compact}
		<div class="ah">
			<h2>{title ?? (isToday ? 'Motion today' : day ? `Motion, ${longDay(day)}` : 'Motion')}</h2>
			<span>15 min steps</span>
		</div>
	{/if}
	<div class="axis" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
	<div class="cams">
		{#each cameras as c (c.channel)}
			{@const a = activity.byChannel(c.channel)}
			{@const st = status[c.channel]}
			<div class="cam" class:on={selected === c.channel}>
				<div class="n">
					<i class:w={st?.warn}></i>{c.name}<small class:warn={st?.warn}>{st?.text ?? summary(c.channel)}</small>
				</div>
				{#if a}
					<Strip
						bins={a.bins}
						{marker}
						label={c.name}
						onpick={onpick && day ? (minute) => onpick(c.channel, dayStart(day) + minute * 60_000) : undefined}
					/>
				{:else}
					<div class="loading" class:err={!!activity.error}>{activity.error ? 'Activity unavailable' : 'Loading…'}</div>
				{/if}
			</div>
		{/each}
	</div>
	{#if children}{@render children()}{/if}
	{#if !compact}
		<div class="legend">
			<p>Seconds of motion per 15 minutes, grey = no recording</p>
			<div class="sw6" aria-hidden="true"><span class="lv-0"></span><span class="lv-1"></span><span class="lv-2"></span><span class="lv-3"></span><span class="lv-4"></span><span class="lv-5"></span></div>
			<div class="lab6"><span>none</span><span>&lt;10 s</span><span>&lt;30 s</span><span>&lt;1 m</span><span>&lt;3 m</span><span>3 m+</span></div>
		</div>
	{/if}
</section>

<style>
	.act {
		background: var(--g0);
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.act.compact {
		background: transparent;
	}
	.ah {
		padding: 18px 20px 6px;
		display: flex;
		align-items: baseline;
		gap: 10px;
	}
	.ah h2 {
		font-size: 15px;
		font-weight: 600;
	}
	.ah span {
		margin-left: auto;
		font-size: 12px;
		color: var(--g7);
	}
	.axis {
		display: flex;
		justify-content: space-between;
		padding: 4px 20px 8px;
		font-size: 11px;
		color: var(--g5);
	}
	.cam {
		padding: 12px 20px 14px;
		border-top: 1px solid var(--g2);
	}
	.compact .cam,
	.compact .axis {
		padding-left: 16px;
		padding-right: 16px;
	}
	.cam.on {
		background: var(--g2);
	}
	.n {
		display: flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
		margin-bottom: 9px;
	}
	.n i {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--ok);
	}
	.n i.w {
		background: var(--warn);
	}
	.n small {
		margin-left: auto;
		font-weight: 400;
		font-size: 12px;
		color: var(--g7);
	}
	.n small.warn {
		color: var(--warn);
	}
	.loading {
		height: 16px;
		border-radius: 2px;
		background: var(--g2);
		font-size: 11px;
		color: var(--g5);
		display: grid;
		place-items: center;
	}
	.cam.on .loading {
		background: var(--g3);
	}
	.legend {
		margin-top: auto;
		padding: 16px 20px 20px;
		border-top: 1px solid var(--g2);
	}
	.legend p {
		font-size: 12px;
		color: var(--g7);
		margin-bottom: 8px;
	}
	.sw6,
	.lab6 {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: 3px;
	}
	.sw6 span {
		height: 10px;
	}
	.lab6 {
		font-size: 12px;
		color: var(--g5);
		margin-top: 5px;
	}
</style>

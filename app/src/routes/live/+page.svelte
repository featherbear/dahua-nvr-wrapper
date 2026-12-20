<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Player from '#lib/components/Player.svelte';
	import ActivityPanel from '#lib/components/ActivityPanel.svelte';
	import { activity, Media } from '#lib/state.svelte.ts';
	import TranscodeToggle from '#lib/components/TranscodeToggle.svelte';
	import { BIN_MINUTES } from '#lib/activity.ts';
	import { clockShort, dayOf, dayStart, formatNvr, parseNvr } from '#lib/time.ts';

	let { data } = $props();
	const phone = new Media('(max-width: 820px)');

	// Coming back from reviewing a past day: show today again.
	$effect(() => {
		if (activity.date && activity.date !== activity.today && !activity.loading) void activity.load();
	});

	const cams = $derived(data.cameras);
	const focus = $derived(Number(page.url.searchParams.get('cam')) || cams[0]?.channel || 0);
	const focused = $derived(cams.find((c) => c.channel === focus) ?? cams[0]);
	const ordered = $derived(focused ? [focused, ...cams.filter((c) => c !== focused)] : cams);

	function setFocus(ch: number) {
		const u = new URL(page.url.href);
		u.searchParams.set('cam', String(ch));
		void goto(u, { replace: true, reset: false });
	}

	function heat(ch: number) {
		const a = activity.byChannel(ch);
		if (!a || activity.date !== activity.today) return 0;
		const i = Math.floor((activity.nowMs - dayStart(activity.today)) / (BIN_MINUTES * 60_000));
		return a.bins[i] ?? 0;
	}

	const lastEvent = $derived(activity.byChannel(focus)?.events.at(-1) ?? null);

	function review(ch: number, ms: number) {
		// a coloured block means motion: go to the first event in that 15 min block, else the exact time
		const bin = Math.floor((ms - dayStart(dayOf(ms))) / (BIN_MINUTES * 60_000)) * BIN_MINUTES * 60_000 + dayStart(dayOf(ms));
		const ev = activity.byChannel(ch)?.events.find((e) => {
			const s = parseNvr(e.start);
			return s >= bin && s < bin + BIN_MINUTES * 60_000;
		});
		void goto(`/review?cam=${ch}&t=${(ev?.start ?? formatNvr(ms)).replace(' ', 'T')}`);
	}

	const res = (s: { width: number; height: number }, q: 'MAIN' | 'SUB') => (s.width ? `${q} ${s.width}×${s.height}` : q);
</script>

<svelte:head><title>Live, Cameras</title></svelte:head>

{#if !cams.length}
	<div class="none">
		{#if data.nvrError}No cameras: the NVR didn't answer.{:else}The NVR reports no connected cameras.{/if}
	</div>
{:else if phone.matches}
	<div class="phone">
		<div class="ph-h">
			<h1>Live</h1>
			<TranscodeToggle />
		</div>
		<div class="pvideo">
			<Player
				stream={focused.live.sub}
				base={data.streamBase}
				kind="live"
				name={focused.name}
				res={res(focused.sub, 'SUB')}
				sourceCodec={focused.sub.codec}
				timeMs={activity.synced ? activity.nowMs : 0}
			/>
		</div>
		<div class="pchips" role="tablist" aria-label="Camera">
			{#each cams as c (c.channel)}
				<button class="pchip" role="tab" aria-selected={c.channel === focus} onclick={() => setFocus(c.channel)}><i></i>{c.name}</button>
			{/each}
		</div>
		<ActivityPanel cameras={cams} selected={focus} compact onpick={review} />
		<div class="ploop">
			{#if lastEvent}
				<a class="back" href="/review?cam={focus}&t={lastEvent.start.replace(' ', 'T')}">
					<span class="ib" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M13 3 6 8l7 5z" /></svg></span>
					Back to last event at {clockShort(lastEvent.start)}
				</a>
			{:else}
				<span class="empty">No motion on {focused.name} today</span>
			{/if}
		</div>
	</div>
{:else}
	<div class="wrap">
		<ActivityPanel cameras={cams} selected={focus} onpick={review} />
		<main class="lgrid" aria-label="Live cameras">
			{#each ordered as c, i (c.channel)}
				{@const big = i === 0}
				<div class="lt" class:big class:foc={big}>
					<Player
						stream={big ? c.live.main : c.live.sub}
						base={data.streamBase}
						kind="live"
						name={c.name}
						res={big ? res(c.main, 'MAIN') : 'SUB'}
						sourceCodec={big ? c.main.codec : c.sub.codec}
						timeMs={activity.synced ? activity.nowMs : 0}
						size={big ? 'lg' : 'sm'}
					/>
					{#if !big}<button class="pick" onclick={() => setFocus(c.channel)} aria-label="Make {c.name} large"></button>{/if}
					<span class="heat lv-{heat(c.channel)}" title="Motion in the current 15 minutes"></span>
				</div>
			{/each}
		</main>
	</div>
{/if}

<style>
	.none {
		padding: 40px 20px;
		color: var(--g7);
	}
	.wrap {
		display: grid;
		grid-template-columns: 350px 1fr;
		min-height: 100%;
	}
	.wrap > :global(.act) {
		border-right: 1px solid var(--g2);
	}
	.lgrid {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 8px;
		padding: 18px 20px;
		align-content: start;
	}
	@media (max-width: 1180px) {
		.lgrid {
			grid-template-columns: repeat(3, 1fr);
		}
	}
	.lt {
		position: relative;
		aspect-ratio: 704 / 576;
		border-radius: 4px;
		overflow: hidden;
	}
	.lt.big {
		grid-column: span 2;
		grid-row: span 2;
	}
	.lt.foc {
		box-shadow: 0 0 0 2px var(--g9);
	}
	.pick {
		position: absolute;
		inset: 0;
		z-index: 1;
	}
	.pick:focus-visible {
		outline-offset: -3px;
	}
	.heat {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 4px;
		z-index: 2;
	}

	.phone {
		display: flex;
		flex-direction: column;
		min-height: 100%;
	}
	.ph-h {
		display: flex;
		align-items: center;
		padding: max(12px, env(safe-area-inset-top)) 16px 12px;
		gap: 10px;
	}
	.ph-h h1 {
		font-size: 22px;
		font-weight: 700;
	}
	.ph-h :global(.chipbtn) {
		margin-left: auto;
	}
	.pvideo {
		aspect-ratio: 3 / 2;
	}
	.pvideo :global(.player) {
		border-radius: 0;
	}
	.pchips {
		display: flex;
		gap: 6px;
		padding: 12px 16px;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.pchip {
		flex: none;
		background: var(--g2);
		border-radius: 999px;
		padding: 8px 13px;
		font-size: 13px;
		font-weight: 500;
		display: flex;
		gap: 6px;
		align-items: center;
		color: var(--g7);
	}
	.pchip[aria-selected='true'] {
		background: var(--g9);
		color: var(--g0);
	}
	.pchip i {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--ok);
	}
	.ploop {
		margin-top: auto;
		position: sticky;
		bottom: 0;
		background: var(--g0);
		border-top: 1px solid var(--g2);
		padding: 10px 16px;
	}
	.back {
		display: flex;
		gap: 10px;
		align-items: center;
		font-size: 13px;
		color: var(--g7);
	}
</style>

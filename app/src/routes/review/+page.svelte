<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ReplayTile from '#lib/components/ReplayTile.svelte';
	import ActivityPanel from '#lib/components/ActivityPanel.svelte';
	import LoopBar from '#lib/components/LoopBar.svelte';
	import ExportSheet from '#lib/components/ExportSheet.svelte';
	import { activity, Media } from '#lib/state.svelte.ts';
	import { BIN_MINUTES, levelFor, type MotionEvent } from '#lib/activity.ts';
	import { addDays, clock, clockShort, dayOf, dayStart, duration, formatNvr, longDay, parseNvr, shortDay } from '#lib/time.ts';

	let { data } = $props();
	const phone = new Media('(max-width: 820px)');
	const cams = $derived(data.cameras);
	const BIN = BIN_MINUTES * 60_000;

	// ---- URL is the source of truth for camera + start time ----
	const cam = $derived(Number(page.url.searchParams.get('cam')) || cams[0]?.channel || 0);
	const camera = $derived(cams.find((c) => c.channel === cam) ?? cams[0]);
	const tParam = $derived(page.url.searchParams.get('t'));
	const startMs = $derived.by(() => {
		if (!tParam) return null;
		try {
			return parseNvr(tParam.replace('T', ' '));
		} catch {
			return null;
		}
	});
	const day = $derived(startMs !== null ? dayOf(startMs) : activity.today);

	function go(ch: number, ms: number, sel?: { start: number; end: number }) {
		ms = Math.min(Math.round(ms / 1000) * 1000, activity.nowMs - 5_000);
		selection = sel ?? { start: ms, end: Math.min(ms + 30_000, activity.nowMs) };
		const u = new URL(page.url.href);
		u.searchParams.set('cam', String(ch));
		u.searchParams.set('t', formatNvr(ms).replace(' ', 'T'));
		paused = false;
		void goto(u, { replace: true, reset: false });
	}

	// Load the day being reviewed.
	$effect(() => {
		if (activity.date && day !== activity.date && !activity.loading) void activity.load(day);
	});

	// No start time yet: open on the camera's last event today, else 5 minutes ago.
	$effect(() => {
		if (startMs !== null || !camera || activity.date !== activity.today) return;
		const ev = activity.byChannel(cam)?.events.at(-1);
		if (ev) go(cam, parseNvr(ev.start), evRange(ev));
		else go(cam, activity.nowMs - 5 * 60_000);
	});

	// ---- playback: one ReplayTile per camera being replayed ----
	const sync = $derived(page.url.searchParams.get('sync') === '1');
	// Desktop always replays every camera: the main view plus a column of the others at the same
	// moment (or, with "All cameras", a grid). The phone replays one camera unless asked.
	const col = $derived(!sync && !phone.matches);
	const active = $derived(sync || col ? cams : camera ? [camera] : []);
	let paused = $state(false);
	let positions = $state<Record<number, number>>({});
	let playing = $state<Record<number, boolean>>({});
	let tiles = $state<Record<number, ReturnType<typeof ReplayTile> | undefined>>({});
	const positionMs = $derived(positions[cam] || startMs || 0);
	let selection = $state<{ start: number; end: number } | null>(null);
	let exportOpen = $state(false);
	let loopHours = $state(1);

	// Synced replay: each NVR session starts 3 to 12 s after it is requested, so tiles begin at
	// different moments. Every 2 s, tiles ahead of the slowest one pause just long enough to line up.
	$effect(() => {
		if (active.length < 2 || paused) return;
		const t = setInterval(() => {
			const live = active.map((c) => c.channel).filter((ch) => playing[ch] && !tiles[ch]?.holding());
			if (live.length < 2) return;
			const pos = live.map((ch) => positions[ch]);
			const lead = Math.max(...pos);
			// a tile stuck more than 20 s behind is stalled; don't hold everyone for it
			const target = Math.min(...pos.filter((p) => lead - p < 20_000));
			live.forEach((ch, i) => {
				const d = pos[i] - target;
				if (d > 600 && d < 20_000) tiles[ch]?.hold(d);
			});
		}, 2_000);
		return () => clearInterval(t);
	});

	function setSync(on: boolean) {
		const u = new URL(page.url.href);
		if (on) u.searchParams.set('sync', '1');
		else u.searchParams.delete('sync');
		// Desktop already replays every camera, so this only changes the layout. On the phone,
		// restart everyone together from the current position.
		if (phone.matches) {
			u.searchParams.set('t', formatNvr(Math.round(positionMs / 1000) * 1000).replace(' ', 'T'));
			paused = false;
		}
		void goto(u, { replace: true, reset: false });
	}

	/** Make another camera the large one without restarting anything. */
	function setMaster(ch: number) {
		const u = new URL(page.url.href);
		u.searchParams.set('cam', String(ch));
		// A plain 30 s selection at the playhead: re-selecting an event that has already played
		// would make the radar loop jump to the next one and restart every tile.
		const pos = Math.round((positions[ch] || positionMs) / 1000) * 1000;
		selection = { start: pos, end: Math.min(pos + 30_000, activity.nowMs) };
		void goto(u, { replace: true, reset: false });
	}

	const syncMbit = $derived(Math.round(cams.reduce((n, c) => n + (c.main.kbps || 4096), 0) / 1000));

	// ---- loop window, events, auto-advance ----
	const win = $derived.by(() => {
		const anchor = startMs ?? activity.nowMs;
		const ds = dayStart(day);
		const de = Math.min(ds + 86_400_000, Math.max(activity.nowMs, ds));
		if (loopHours >= 24) return { from: ds, to: ds + 86_400_000 };
		const len = loopHours * 3_600_000;
		let to = Math.min(de, anchor + len / 4);
		let from = to - len;
		if (from < ds) {
			from = ds;
			to = ds + len;
		}
		return { from, to };
	});
	const camEvents = $derived(activity.date === day ? (activity.byChannel(cam)?.events ?? []) : []);
	const loopEvents = $derived(camEvents.filter((e) => parseNvr(e.end) >= win.from && parseNvr(e.start) <= win.to));
	const evRange = (e: MotionEvent) => ({ start: parseNvr(e.start), end: Math.max(parseNvr(e.end), parseNvr(e.start) + 5_000) });
	// Opened from a link: select the event that starts here, else the next 30 s.
	$effect(() => {
		if (selection || startMs === null || activity.date !== day) return;
		const ev = camEvents.find((e) => parseNvr(e.start) === startMs);
		selection = ev ? evRange(ev) : { start: startMs, end: Math.min(startMs + 30_000, activity.nowMs) };
	});
	const current = $derived(selection ? camEvents.find((e) => parseNvr(e.start) === selection!.start) : undefined);

	$effect(() => {
		// Radar loop: after the selected event ends, play the next one in the window (wrapping).
		if (paused || !current || !playing[cam]) return;
		if (positionMs > parseNvr(current.end) + 1_500) {
			const i = loopEvents.indexOf(current);
			const next = loopEvents[i + 1] ?? loopEvents[0];
			if (next && next !== current) go(cam, parseNvr(next.start), evRange(next));
			else go(cam, parseNvr(current.start), evRange(current));
		}
	});

	function step(dir: 1 | -1) {
		const ref = positionMs - (dir < 0 ? 3_000 : 0);
		const list = camEvents;
		const ev = dir > 0 ? list.find((e) => parseNvr(e.start) > ref + 1_000) : list.findLast((e) => parseNvr(e.start) < ref);
		if (ev) go(cam, parseNvr(ev.start), evRange(ev));
	}

	function toggle() {
		if (paused) go(cam, positionMs, selection ?? undefined);
		else paused = true;
	}

	function pickBin(ch: number, ms: number) {
		// a coloured block means motion: go to the first event in that 15 min block, else the exact time
		const bin = Math.floor((ms - dayStart(day)) / BIN) * BIN + dayStart(day);
		const ev = activity.byChannel(ch)?.events.find((e) => {
			const s = parseNvr(e.start);
			return s >= bin && s < bin + BIN;
		});
		if (ev) go(ch, parseNvr(ev.start), evRange(ev));
		else go(ch, ms);
	}

	function changeDay(d: string) {
		if (!d || d > activity.today) return;
		const tod = (startMs ?? activity.nowMs) - dayStart(day);
		go(cam, dayStart(d) + tod);
	}

	// events near the playhead across all cameras, for the cards
	const cards = $derived.by(() => {
		if (activity.date !== day) return [];
		const all = activity.cameras.flatMap((a) => a.events.map((e) => ({ ...e, channel: a.channel })));
		return all
			.filter((e) => parseNvr(e.end) >= win.from && parseNvr(e.start) <= win.to)
			.sort((a, b) => Math.abs(parseNvr(a.start) - positionMs) - Math.abs(parseNvr(b.start) - positionMs))
			.slice(0, 8)
			.sort((a, b) => a.start.localeCompare(b.start));
	});
	const nameOf = (ch: number) => cams.find((c) => c.channel === ch)?.name ?? `Camera ${ch}`;

	// the 15 min bin under the playhead, for the panel's event list
	const binStart = $derived(Math.floor((positionMs - dayStart(day)) / BIN) * BIN + dayStart(day));
	const binEvents = $derived(camEvents.filter((e) => parseNvr(e.end) >= binStart && parseNvr(e.start) < binStart + BIN));
	const isLiveEdge = (e: MotionEvent) => day === activity.today && activity.nowMs - parseNvr(e.end) < 90_000;
</script>

<svelte:head><title>Review, Cameras</title></svelte:head>

{#snippet dayNav()}
	<div class="daynav">
		<button class="ib" aria-label="Previous day" onclick={() => changeDay(addDays(day, -1))}>
			<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m10 3-5 5 5 5" /></svg>
		</button>
		<label class="chipbtn date">
			<span class="sr-only">Day</span>
			{phone.matches ? shortDay(day) : longDay(day)}
			<input type="date" value={day} max={activity.today} onchange={(e) => changeDay(e.currentTarget.value)} />
		</label>
		<button class="ib" aria-label="Next day" disabled={day >= activity.today} onclick={() => changeDay(addDays(day, 1))}>
			<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m6 3 5 5-5 5" /></svg>
		</button>
		{#if day !== activity.today || !phone.matches}
			<a class="chipbtn golive" href="/live?cam={cam}"><span class="dot"></span>Go live</a>
		{/if}
	</div>
{/snippet}

{#snippet stage(onPhone: boolean)}
	{#if startMs !== null && active.length}
		<div class="tiles" class:sync class:col>
			{#each active as c (c.channel)}
				{@const master = c.channel === cam}
				<div class="tile" class:master={(sync || col) && master} style:grid-row={col && master ? `1 / span ${Math.max(active.length - 1, 1)}` : undefined}>
					<ReplayTile
						bind:this={tiles[c.channel]}
						channel={c.channel}
						name={c.name}
						res={master && !onPhone ? `MAIN ${c.main.width}×${c.main.height}` : 'MAIN'}
						codec={c.main.codec}
						base={data.streamBase}
						{startMs}
						{paused}
						size={master ? (onPhone ? 'sm' : 'lg') : onPhone || col ? 'xs' : 'sm'}
						bind:positionMs={() => positions[c.channel] ?? 0, (v) => (positions[c.channel] = v)}
						bind:playing={() => playing[c.channel] ?? false, (v) => (playing[c.channel] = v)}
					/>
					{#if (sync || col) && !master}
						<button class="pick" onclick={() => setMaster(c.channel)} aria-label="Make {c.name} the main view"></button>
					{/if}
				</div>
			{/each}
		</div>
	{:else}
		<div class="placeholder">{activity.error ? `Activity unavailable: ${activity.error}` : 'Loading…'}</div>
	{/if}
{/snippet}

{#snippet syncToggle(small: boolean)}
	<button
		class="chipbtn sync"
		class:small
		aria-pressed={sync}
		title={phone.matches
			? `Replay all ${cams.length} cameras at the same moment. Uses about ${syncMbit} Mbit/s.`
			: 'Show all cameras the same size'}
		onclick={() => setSync(!sync)}>All cameras</button
	>
{/snippet}

{#snippet syncDesk()}{@render syncToggle(false)}{/snippet}

{#if !cams.length}
	<div class="none">{data.nvrError ? "No cameras: the NVR didn't answer." : 'The NVR reports no connected cameras.'}</div>
{:else if phone.matches}
	<div class="phone">
		<div class="ph-h"><h1>Review</h1>{@render dayNav()}</div>
		<div class="pvideo" class:sync>{@render stage(true)}</div>
		<LoopBar
			compact
			from={win.from}
			to={win.to}
			events={camEvents}
			{positionMs}
			{selection}
			{paused}
			{loopHours}
			kbps={camera?.main.kbps ?? 0}
			maxSeconds={data.maxExportSeconds}
			exportId={data.nextExportId}
			onprev={() => step(-1)}
			onnext={() => step(1)}
			ontoggle={toggle}
			onseek={(ms) => go(cam, ms)}
			onloop={(h) => (loopHours = h)}
			onexport={() => (exportOpen = true)}
		/>
		<div class="pexp">
			{@render syncToggle(true)}
			{#if selection}
				<span><b>{clock(selection.start)} – {clock(selection.end)}</b> {duration((selection.end - selection.start) / 1000)}</span>
				<button class="btn sm" onclick={() => (exportOpen = true)}>Export</button>
			{/if}
		</div>
		<ActivityPanel cameras={cams} selected={cam} markerMs={positionMs || null} compact onpick={pickBin} />
	</div>
{:else}
	<div class="wrap">
		<div class="left">
			{@render dayNav()}
			<ActivityPanel cameras={cams} selected={cam} markerMs={positionMs || null} onpick={pickBin}>
				{#if camera}
					<div class="hour">
						<h3>{camera.name}, {clockShort(binStart)} – {clockShort(binStart + BIN)}</h3>
						{#each binEvents as e (e.start)}
							<button class="ev" class:on={current === e} onclick={() => go(cam, parseNvr(e.start), evRange(e))}>
								<span class="sw lv-{levelFor(e.seconds)}"></span><span class="t">{clock(e.start)}</span><span class="c">{e.label}</span><span class="l">{isLiveEdge(e) ? 'ongoing' : duration(e.seconds)}</span>
							</button>
						{:else}
							<p class="empty">No motion in these 15 minutes</p>
						{/each}
					</div>
				{/if}
			</ActivityPanel>
		</div>
		<main class="stage">
			<div class="video" class:sync class:col>{@render stage(false)}</div>
			<div class="loopwrap">
				<LoopBar
					from={win.from}
					to={win.to}
					events={camEvents}
					{positionMs}
					{selection}
					{paused}
					{loopHours}
					kbps={camera?.main.kbps ?? 0}
					maxSeconds={data.maxExportSeconds}
					exportId={data.nextExportId}
					onprev={() => step(-1)}
					onnext={() => step(1)}
					ontoggle={toggle}
					onseek={(ms) => go(cam, ms)}
					onloop={(h) => (loopHours = h)}
					onexport={() => (exportOpen = true)}
					extra={syncDesk}
				/>
			</div>
			<div class="cards">
				{#each cards as e (e.channel + e.start)}
					<button class="card" class:on={e.channel === cam && current?.start === e.start} onclick={() => go(e.channel, parseNvr(e.start), evRange(e))}>
						<span class="sw lv-{levelFor(e.seconds)}"></span>
						<b>{clock(e.start)} {nameOf(e.channel)}</b>
						<span class="len">{isLiveEdge(e) ? 'ongoing' : duration(e.seconds)}</span>
						<small>{e.label}</small>
					</button>
				{:else}
					<p class="empty">No motion on any camera between {clockShort(win.from)} and {clockShort(win.to)}</p>
				{/each}
			</div>
		</main>
	</div>
{/if}

{#if camera && selection}
	<ExportSheet
		bind:open={exportOpen}
		channel={cam}
		camera={camera.name}
		start={selection.start}
		end={selection.end}
		width={camera.main.width}
		height={camera.main.height}
		kbps={camera.main.kbps}
		maxSeconds={data.maxExportSeconds}
		exportId={data.nextExportId}
	/>
{/if}

<style>
	.none,
	.placeholder {
		padding: 40px 20px;
		color: var(--g7);
	}
	.placeholder {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: var(--g0);
		font-size: 13px;
	}
	.wrap {
		display: grid;
		grid-template-columns: 350px 1fr;
		min-height: 100%;
	}
	.left {
		background: var(--g0);
		border-right: 1px solid var(--g2);
		display: flex;
		flex-direction: column;
	}
	.left > :global(.act) {
		flex: 1;
	}
	.daynav {
		display: flex;
		gap: 6px;
		align-items: center;
		padding: 14px 20px 0;
	}
	.daynav .ib:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.date {
		position: relative;
		cursor: pointer;
		height: 36px;
	}
	.date input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
		width: 100%;
	}
	.date:has(input:focus-visible) {
		outline: 2px solid var(--r1);
		outline-offset: 2px;
	}
	.golive {
		margin-left: auto;
		height: 36px;
	}
	.hour {
		padding: 14px 20px;
		border-top: 1px solid var(--g2);
		display: grid;
		gap: 2px;
		align-content: start;
	}
	.hour h3 {
		font-size: 12px;
		font-weight: 600;
		color: var(--g7);
		margin-bottom: 6px;
	}
	.ev {
		display: grid;
		grid-template-columns: 12px 72px 1fr auto;
		gap: 10px;
		align-items: center;
		padding: 7px 8px;
		border-radius: 5px;
		font-size: 13px;
		text-align: left;
	}
	.ev:hover {
		background: var(--g1);
	}
	.ev.on {
		background: var(--g2);
	}
	.sw {
		width: 10px;
		height: 10px;
		border-radius: 2px;
	}
	.ev .c,
	.ev .l {
		color: var(--g7);
	}
	.ev .l {
		font-size: 12px;
	}

	.stage {
		display: grid;
		grid-template-columns: 1fr 168px;
		align-content: start;
		gap: 14px 12px;
		padding: 18px 20px;
		min-width: 0;
	}
	.video {
		position: relative;
		aspect-ratio: 3 / 2;
		max-height: calc(100dvh - 330px);
		width: 100%;
		justify-self: center;
	}
	.video.sync {
		grid-column: 1 / -1;
		aspect-ratio: auto;
		max-height: none;
	}
	.tiles {
		position: absolute;
		inset: 0;
	}
	.tile {
		position: relative;
		width: 100%;
		height: 100%;
	}
	.tiles.sync {
		position: static;
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 8px;
	}
	.tiles.sync .tile {
		aspect-ratio: 3 / 2;
		height: auto;
		border-radius: 4px;
	}
	.tiles.sync .master {
		grid-column: span 2;
		grid-row: span 2;
		order: -1;
		box-shadow: 0 0 0 2px var(--g9);
		border-radius: 4px;
	}
	.pvideo.sync {
		aspect-ratio: auto;
	}
	.pvideo .tiles.sync {
		grid-template-columns: 1fr 1fr;
		gap: 2px;
	}
	.pvideo .tiles.sync .master {
		grid-column: 1 / -1;
		grid-row: auto;
		box-shadow: none;
	}
	.chipbtn.sync {
		height: 36px;
	}
	.chipbtn.sync.small {
		height: 32px;
		padding: 6px 10px;
	}
	/* desktop: main view with the other cameras in a column beside it, all at the same moment */
	.video.col {
		grid-column: 1 / -1;
		aspect-ratio: auto;
		max-height: none;
	}
	.tiles.col {
		position: static;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 168px;
		align-content: start;
		gap: 8px 12px;
	}
	.tiles.col .tile {
		grid-column: 2;
		aspect-ratio: 704 / 576;
		height: auto;
	}
	.tiles.col .master {
		grid-column: 1;
		aspect-ratio: 3 / 2;
		max-height: calc(100dvh - 330px);
		justify-self: center;
	}
	.pick {
		position: absolute;
		inset: 0;
		z-index: 1;
	}
	.loopwrap,
	.cards {
		grid-column: 1 / -1;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: 8px;
	}
	.card {
		background: var(--g0);
		border-radius: 6px;
		padding: 10px 12px;
		display: grid;
		grid-template-columns: auto 1fr auto;
		gap: 4px 10px;
		align-items: center;
		font-size: 13px;
		box-shadow: inset 0 0 0 1px var(--g2);
		text-align: left;
	}
	.card:hover {
		box-shadow: inset 0 0 0 1px var(--g4);
	}
	.card.on {
		box-shadow: inset 0 0 0 2px var(--g9);
	}
	.card .sw {
		height: 28px;
		grid-row: span 2;
	}
	.card b {
		font-weight: 600;
	}
	.card small,
	.card .len {
		color: var(--g7);
		font-size: 12px;
	}
	.card .len {
		grid-row: span 2;
	}

	.phone {
		display: flex;
		flex-direction: column;
	}
	.ph-h {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
		padding: max(12px, env(safe-area-inset-top)) 16px 12px;
	}
	.ph-h h1 {
		font-size: 22px;
		font-weight: 700;
	}
	.ph-h .daynav {
		padding: 0;
		margin-left: auto;
	}
	.pvideo {
		position: relative;
		aspect-ratio: 3 / 2;
	}
	.pvideo :global(.player) {
		border-radius: 0;
	}
	.pexp {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 16px;
		font-size: 13px;
		color: var(--g7);
		border-bottom: 1px solid var(--g2);
	}
	.pexp b {
		color: var(--g9);
	}
	.pexp .btn {
		margin-left: auto;
	}
</style>

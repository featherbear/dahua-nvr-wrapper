<script lang="ts">
	import { onMount } from 'svelte';
	import { clock, dayOf, duration, longDay } from '#lib/time.ts';

	interface Job {
		id: string;
		channel: number;
		camera: string;
		start: string;
		end: string;
		seconds: number;
		format: 'h265' | 'h264';
		status: 'preparing' | 'ready' | 'failed';
		progress: number;
		bytes: number;
		error: string | null;
		createdAt: string;
		by: string;
	}

	let jobs = $state<Job[] | null>(null);
	let loadError = $state<string | null>(null);
	let deleting = $state<string | null>(null);
	let playing = $state<string | null>(null); // export id being previewed
	let playError = $state<Record<string, string>>({});

	function previewFailed(j: Job) {
		playError[j.id] =
			j.format === 'h265'
				? "This browser can't play H.265. Download the file, or export the clip again as H.264."
				: "This clip couldn't be played here. Download the file instead.";
		playing = null;
	}

	async function load() {
		try {
			const res = await fetch('/api/exports');
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			jobs = ((await res.json()) as Job[]).toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
			loadError = null;
		} catch (e) {
			loadError = (e as Error).message;
		}
	}

	onMount(() => {
		void load();
		const t = setInterval(() => {
			if (jobs?.some((j) => j.status === 'preparing')) void load();
		}, 1500);
		return () => clearInterval(t);
	});

	async function remove(j: Job) {
		if (!confirm(`Delete ${j.id}? The file is removed from the server.`)) return;
		deleting = j.id;
		await fetch(`/api/exports/${j.id}`, { method: 'DELETE' });
		deleting = null;
		await load();
	}

	const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
	const fmt = (f: Job['format']) => (f === 'h265' ? 'MP4 H.265' : 'MP4 H.264');
</script>

<svelte:head><title>Exports, Cameras</title></svelte:head>

<div class="page">
	<header>
		<h1>Exports</h1>
		<p>Clips cut from the NVR at the exact times you picked. Files stay on this server until you delete them.</p>
	</header>

	{#if loadError}
		<p class="err" role="alert">Couldn't load exports: {loadError}</p>
	{/if}

	{#if jobs === null}
		<p class="empty">Loading…</p>
	{:else if !jobs.length}
		<div class="none">
			<p>No exports yet.</p>
			<p class="empty">In Review, pick an event or a stretch of the loop bar, then choose Export.</p>
			<a class="btn ghost" href="/review">Go to Review</a>
		</div>
	{:else}
		<ul>
			{#each jobs as j (j.id)}
				<li class="row" class:failed={j.status === 'failed'} class:media={j.status === 'ready'}>
					{#if j.status === 'ready'}
						<div class="preview">
							{#if playing === j.id}
								<!-- svelte-ignore a11y_media_has_caption -->
								<video
									src="/api/exports/{j.id}?inline=1"
									poster="/api/exports/{j.id}/poster"
									controls
									autoplay
									playsinline
									onerror={() => previewFailed(j)}
									onloadedmetadata={(e) => e.currentTarget.videoWidth === 0 && previewFailed(j)}
								></video>
							{:else}
								<button class="poster" onclick={() => (playing = j.id)} aria-label="Play {j.id} here">
									<img src="/api/exports/{j.id}/poster" alt="" loading="lazy" />
									<span class="play" aria-hidden="true"
										><svg width="18" height="18" viewBox="0 0 16 16"><path d="M4.5 3v10l8-5z" fill="currentColor" /></svg></span
									>
									<span class="len">{duration(j.seconds)}</span>
								</button>
							{/if}
						</div>
					{/if}
					<div class="info">
					<div class="hd">
						<b class:err={j.status === 'failed'}>{j.id}. {j.camera}</b>
						<span>
							{#if j.status === 'preparing'}{Math.round(j.progress * 100)} %{:else if j.status === 'ready'}{size(j.bytes)}{:else}failed{/if}
						</span>
					</div>
					<p class="meta">
						{longDay(dayOf(j.start))}, {clock(j.start)} – {clock(j.end)}, {duration(j.seconds)}, {fmt(j.format)}
					</p>
					{#if j.status === 'preparing'}
						<div class="prog" role="progressbar" aria-valuenow={Math.round(j.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="{j.id} progress">
							<span style="width:{Math.max(2, j.progress * 100)}%"></span>
						</div>
						<p class="meta">Fetching {clock(j.start)} – {clock(j.end)} from the NVR{j.format === 'h264' ? ' and converting to H.264' : ''}</p>
					{:else if j.status === 'failed'}
						<p class="meta">{j.error ?? 'The NVR stopped sending video.'}</p>
					{/if}
					<div class="acts">
						{#if j.status === 'ready'}
							<a class="btn sm" href="/api/exports/{j.id}" download>Download MP4</a>
						{:else if j.status === 'failed'}
							<a class="btn sm ghost" href="/review?cam={j.channel}&t={j.start.replace(' ', 'T')}">Change range</a>
						{/if}
						{#if j.status !== 'preparing'}
							<button class="btn sm ghost" onclick={() => remove(j)} disabled={deleting === j.id}>Delete</button>
						{/if}
					</div>
					{#if playError[j.id]}<p class="meta err">{playError[j.id]}</p>{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.page {
		max-width: 760px;
		margin: 0 auto;
		padding: 28px 20px 40px;
		display: grid;
		gap: 18px;
	}
	h1 {
		font-size: 22px;
		font-weight: 700;
	}
	header p {
		color: var(--g7);
		margin-top: 4px;
		max-width: 62ch;
	}
	ul {
		list-style: none;
		display: grid;
		gap: 8px;
	}
	.row {
		background: var(--g0);
		border-radius: 8px;
		padding: 14px;
		display: grid;
		gap: 8px;
		font-size: 13.5px;
	}
	.row.media {
		grid-template-columns: 200px minmax(0, 1fr);
		align-items: start;
		gap: 14px;
	}
	.info {
		display: grid;
		gap: 8px;
		min-width: 0;
	}
	.preview {
		position: relative;
		aspect-ratio: 3 / 2;
		background: var(--g1);
		border-radius: 5px;
		overflow: hidden;
	}
	.row.media:has(video) {
		grid-template-columns: minmax(0, 1fr);
	}
	.preview video,
	.poster,
	.poster img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
		background: var(--g0);
	}
	.poster {
		position: relative;
		padding: 0;
	}
	.play {
		position: absolute;
		left: 50%;
		top: 50%;
		translate: -50% -50%;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: rgba(14, 17, 20, 0.75);
		color: var(--g9);
		transition: background 150ms var(--ease);
	}
	.poster:hover .play {
		background: var(--g9);
		color: var(--g0);
	}
	.poster .len {
		position: absolute;
		right: 6px;
		bottom: 6px;
		font-size: 12px;
		background: rgba(14, 17, 20, 0.85);
		padding: 2px 6px;
		border-radius: 4px;
	}
	.hd {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
	.hd b {
		font-weight: 600;
		font-size: 14.5px;
	}
	.hd span,
	.meta {
		color: var(--g7);
	}
	.prog {
		height: 6px;
		background: var(--g3);
		border-radius: 3px;
		overflow: hidden;
	}
	.prog span {
		display: block;
		height: 100%;
		background: var(--g9);
		transition: width 600ms var(--ease);
	}
	.acts {
		display: flex;
		gap: 6px;
	}
	.acts:empty {
		display: none;
	}
	.none {
		display: grid;
		gap: 8px;
		justify-items: start;
		padding: 20px 0;
	}
	.none .btn {
		margin-top: 6px;
	}
	@media (max-width: 820px) {
		.row.media {
			grid-template-columns: minmax(0, 1fr);
		}
		.page {
			padding-top: max(16px, env(safe-area-inset-top));
		}
	}
</style>

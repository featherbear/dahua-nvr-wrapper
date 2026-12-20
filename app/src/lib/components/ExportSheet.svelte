<script lang="ts">
	import { goto } from '$app/navigation';
	import { clock, duration, formatNvr, longDay, dayOf, parseNvr } from '#lib/time.ts';

	interface Props {
		open: boolean;
		channel: number;
		camera: string;
		start: number;
		end: number;
		width: number;
		height: number;
		kbps: number;
		maxSeconds: number;
		exportId: string;
	}
	let { open = $bindable(), channel, camera, start, end, width, height, kbps, maxSeconds, exportId }: Props = $props();

	let from = $state('');
	let to = $state('');
	let format = $state<'h265' | 'h264'>('h265');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let dialog: HTMLDialogElement;

	$effect(() => {
		if (open) {
			from = clock(start);
			to = clock(end);
			error = null;
			if (!dialog.open) dialog.showModal();
		} else if (dialog.open) dialog.close();
	});

	const day = $derived(dayOf(start));
	const range = $derived.by(() => {
		const norm = (v: string) => (v.length === 5 ? `${v}:00` : v);
		try {
			const a = parseNvr(`${day} ${norm(from)}`);
			let b = parseNvr(`${day} ${norm(to)}`);
			if (b <= a) b += 86_400_000; // crosses midnight
			return { a, b, s: (b - a) / 1000 };
		} catch {
			return null;
		}
	});
	const mb = $derived(range ? (range.s * (kbps || 4096)) / 8 / 1024 : 0);
	const invalid = $derived(!range ? 'Enter start and end as HH:MM:SS.' : range.s > maxSeconds ? `Clips can be at most ${duration(maxSeconds)}.` : null);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!range || invalid) return;
		busy = true;
		error = null;
		try {
			const res = await fetch('/api/exports', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ channel, start: formatNvr(range.a), end: formatNvr(range.b), format })
			});
			if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
			open = false;
			await goto('/exports');
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<dialog bind:this={dialog} onclose={() => (open = false)} onclick={(e) => e.target === dialog && (open = false)} aria-labelledby="exp-h">
	<form class="sheet" onsubmit={submit}>
		<span class="grab" aria-hidden="true"></span>
		<h3 id="exp-h">Export clip</h3>
		<div class="rng">
			<span>{camera}, {longDay(day)}</span>
			<div class="times">
				<label><span class="sr-only">Start</span><input type="time" step="1" bind:value={from} required /></label>
				<b>–</b>
				<label><span class="sr-only">End</span><input type="time" step="1" bind:value={to} required /></label>
			</div>
			<span class:err={!!invalid}>
				{#if invalid}{invalid}{:else}{duration(range!.s)}, main stream {width}×{height}, ≈ {mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB, limit {duration(maxSeconds)}{/if}
			</span>
		</div>
		<fieldset>
			<legend class="sr-only">Format</legend>
			<label class="radio"><input type="radio" name="format" value="h265" bind:group={format} /><i></i>MP4 H.265</label>
			<label class="radio"><input type="radio" name="format" value="h264" bind:group={format} /><i></i>MP4 H.264 (compatible)</label>
		</fieldset>
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		<div class="acts">
			<button type="button" class="btn ghost" onclick={() => (open = false)}>Cancel</button>
			<button class="btn" disabled={busy || !!invalid}>{busy ? 'Starting…' : `Export as ${exportId}`}</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		margin: auto;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		width: min(440px, 100%);
		max-width: 100%;
	}
	dialog::backdrop {
		background: rgba(5, 6, 8, 0.55);
	}
	.sheet {
		background: var(--g2);
		border-radius: 12px;
		padding: 18px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
	}
	.grab {
		display: none;
		width: 40px;
		height: 5px;
		border-radius: 3px;
		background: var(--g4);
		justify-self: center;
	}
	h3 {
		font-size: 18px;
		font-weight: 700;
	}
	.rng {
		min-width: 0;
		grid-template-columns: minmax(0, 1fr);
		background: var(--g0);
		border-radius: 8px;
		padding: 12px 14px;
		display: grid;
		gap: 6px;
	}
	.rng > span {
		font-size: 13px;
		color: var(--g7);
	}
	.rng > span.err {
		color: var(--err);
	}
	.times {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.times label {
		flex: 1;
		min-width: 0;
	}
	.times b {
		font-size: 20px;
	}
	input[type='time'] {
		background: var(--g1);
		border: 0;
		border-radius: 6px;
		padding: 6px 8px;
		font-size: 20px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		box-shadow: inset 0 0 0 1px var(--g3);
		min-width: 0;
		width: 100%;
	}
	input[type='time']:focus-visible {
		outline: 2px solid var(--r1);
	}
	fieldset {
		border: 0;
		display: grid;
		gap: 8px;
	}
	.radio {
		display: flex;
		gap: 12px;
		align-items: center;
		background: var(--g1);
		border-radius: 8px;
		padding: 12px 14px;
		font-size: 14px;
		box-shadow: inset 0 0 0 1px var(--g3);
		cursor: pointer;
	}
	.radio input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.radio i {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		box-shadow: inset 0 0 0 2px var(--g7);
		flex: none;
	}
	.radio:has(input:checked) {
		box-shadow: inset 0 0 0 2px var(--g9);
	}
	.radio:has(input:checked) i {
		box-shadow: inset 0 0 0 5px var(--g9);
	}
	.radio:has(input:focus-visible) {
		outline: 2px solid var(--r1);
		outline-offset: 2px;
	}
	.acts {
		display: flex;
		gap: 8px;
		justify-content: flex-end;
	}
	p.err {
		font-size: 13px;
	}
	@media (max-width: 820px) {
		dialog {
			margin: auto 0 0;
			width: 100%;
		}
		.sheet {
			border-radius: 18px 18px 0 0;
			padding: 10px 18px max(24px, env(safe-area-inset-bottom));
		}
		.grab {
			display: block;
		}
		.acts .btn:last-child {
			flex: 1;
			padding: 14px;
		}
	}
</style>

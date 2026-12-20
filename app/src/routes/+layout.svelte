<script lang="ts">
	import '@fontsource-variable/public-sans';
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { activity } from '#lib/state.svelte.ts';
	import TranscodeToggle from '#lib/components/TranscodeToggle.svelte';
	import { longDay } from '#lib/time.ts';

	let { children, data } = $props();

	const tabs = [
		{ href: '/live', label: 'Live' },
		{ href: '/review', label: 'Review' },
		{ href: '/exports', label: 'Exports' }
	];
	const isLogin = $derived(page.url.pathname === '/login');
	const current = $derived(tabs.find((t) => page.url.pathname.startsWith(t.href))?.href);
	let retrying = $state(false);

	onMount(() => {
		if (!isLogin) activity.start();
		return () => activity.stop();
	});

	async function retry() {
		retrying = true;
		await invalidateAll();
		await activity.load(activity.date ?? undefined);
		retrying = false;
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="theme-color" content="#0E1114" />
	<title>Cameras</title>
</svelte:head>

{#if isLogin}
	{@render children()}
{:else}
	<div class="shell">
		<header class="top">
			<a class="brand" href="/live">Cameras</a>
			<nav class="tabs" aria-label="Sections">
				{#each tabs as t (t.href)}
					<a href={t.href} aria-current={current === t.href ? 'page' : undefined}>{t.label}</a>
				{/each}
			</nav>
			<div class="r">
				<span class="host">NVR address: {data.nvr}</span>
				{#if activity.date}<span class="day">{longDay(activity.today)}</span>{/if}
				<TranscodeToggle />
				{#if data.user && data.user !== 'dev'}
					<form method="POST" action="/logout"><button class="chipbtn">Sign out</button></form>
				{/if}
			</div>
		</header>

		{#if data.nvrError || data.videoError}
			<div class="banner" role="alert">
				<span title={data.nvrError ?? data.videoError ?? ''}>
					{#if data.nvrError}Can't reach the NVR at {data.nvr}. Check the connection, then retry.{:else}The NVR is fine, but the video relay (go2rtc) isn't running. Restart it, then retry.{/if}
				</span>
				<button class="btn sm ghost" onclick={retry} disabled={retrying}>{retrying ? 'Retrying…' : 'Retry'}</button>
			</div>
		{/if}

		<div class="body">{@render children()}</div>

		<nav class="pnav" aria-label="Sections">
			{#each tabs as t (t.href)}
				<a href={t.href} aria-current={current === t.href ? 'page' : undefined}>
					{#if t.href === '/live'}
						<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2.5" y="5" width="12" height="12" rx="2" /><path d="m14.5 9 5-3v10l-5-3" /></svg>
					{:else if t.href === '/review'}
						<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path d="M11 6v5l3 2" /></svg>
					{:else}
						<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M11 3v11m-4-4 4 4 4-4M4 18h14" /></svg>
					{/if}
					{t.label}
				</a>
			{/each}
		</nav>
	</div>
{/if}

<style>
	.shell {
		height: 100dvh;
		display: grid;
		grid-template-rows: 56px auto 1fr;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 24px;
		padding: 0 20px;
		background: var(--g0);
		border-bottom: 1px solid var(--g2);
		min-width: 0;
	}
	.brand {
		font-weight: 700;
		font-size: 16px;
	}
	.tabs {
		display: flex;
		gap: 2px;
		height: 100%;
	}
	.tabs a {
		display: flex;
		align-items: center;
		padding: 0 14px;
		font-weight: 500;
		color: var(--g7);
		box-shadow: inset 0 -2px 0 transparent;
	}
	.tabs a:hover {
		color: var(--g9);
	}
	.tabs a[aria-current='page'] {
		color: var(--g9);
		box-shadow: inset 0 -2px 0 var(--g9);
	}
	.r {
		margin-left: auto;
		display: flex;
		gap: 10px;
		align-items: center;
		color: var(--g7);
		font-size: 13px;
	}
	.banner {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 10px 20px;
		background: #3a1c1d;
		color: var(--err);
		font-size: 13.5px;
	}
	.banner button {
		margin-left: auto;
	}
	.body {
		min-height: 0;
		overflow: auto;
	}
	.pnav {
		display: none;
	}

	@media (max-width: 820px) {
		.shell {
			grid-template-rows: 0 auto 1fr auto;
		}
		.top {
			visibility: hidden;
			overflow: hidden;
			border: 0;
		}
		.pnav {
			display: grid;
			grid-template-columns: repeat(3, 1fr);
			background: var(--g0);
			border-top: 1px solid var(--g2);
			padding: 8px 0 max(10px, env(safe-area-inset-bottom));
		}
		.pnav a {
			display: grid;
			justify-items: center;
			gap: 4px;
			font-size: 12px;
			font-weight: 500;
			color: var(--g7);
			padding: 2px 0;
		}
		.pnav a[aria-current='page'] {
			color: var(--g9);
		}
	}
</style>

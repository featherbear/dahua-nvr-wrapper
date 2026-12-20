<script lang="ts">
	import { prefs, setForceH264 } from '#lib/state.svelte.ts';
</script>

<!--
	Auto: H.265 where this browser can play it, H.264 only where it can't.
	Always: H.264 everywhere (the server transcodes; about a second more delay).
	There is deliberately no "off": a browser without H.265 would show nothing.
-->
<button
	class="chipbtn"
	class:on={prefs.forceH264}
	title={prefs.forceH264
		? 'Always: the sub and main streams in use are transcoded to H.264 on the server, which adds about a second of delay. Click for Auto.'
		: 'Auto: H.265 where this browser can play it. Otherwise the sub and main streams in use are transcoded to H.264. Click to always use H.264.'}
	onclick={() => setForceH264(!prefs.forceH264)}>H.264 transcoding: {prefs.forceH264 ? 'Always' : 'Auto'}</button
>

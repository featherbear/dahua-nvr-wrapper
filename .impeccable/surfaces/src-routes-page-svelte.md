---
version: 1
slug: "src-routes-page-svelte"
primary_target: "src/routes/+page.svelte"
related_targets: []
---

# Surface brief: camera app shell (Live / Review / Exports)

- **Scope:** the whole app shell: live grid, review (activity strips + stage + loop bar), export flow, phone layout.
- **Mode:** Operate.
- **Audience/job:** the owner and a small admin team. Quick "what's happening now" checks, plus finding and exporting incidents. Phone over a VPN and a desktop are both first-class.
- **Proof:** real camera names, resolutions and recording structure (PLAN.md §2). Sample motion data is labelled as sample until wired to `mediaFileFind`.
- **Constraints:** no NVR config, no PTZ. H.265 native or converted, with the stream labelled honestly. Exports use exact time ranges.
- **Open decisions:** activity bin size (15 min default; 5 min when zoomed); whether Live gets its own grid tab or stays inside Review with the stamp flipped to LIVE.

## Direction contract

**THESIS:** Read motion like the rain radar. Every camera's day is an intensity strip, and the stage loops back through what moved. It refuses the category default of a grey grid with a blue playhead timeline.

**OWN-WORLD:** Charcoal map ground on a numbered cool ramp g0–g9. The radar intensity ramp (pale blue, green, yellow, orange, red) means motion-seconds per bin and nothing else; grey hatching means video loss. A yellow REPLAY stamp and a red LIVE stamp sit on the stage. Public Sans with tabular numerals throughout. Flat colour only, no gradients, glows or textures. Views reflow by whole tiles.

**STORY:** The user glances at the strips to see which camera moved and when, taps a hot cell, and the stage replays that moment under its timestamp. They step or loop through the hour's events, select a range with a running total against the 30 min limit, and export it as EXP-nnnn (H.265 fast, or H.264 compatible). One tap returns the stage to LIVE.

**FIRST VIEWPORT:** Desktop: a top bar (Cameras · Live/Review/Exports tabs · date · Live pill). On the left, a 350 px activity panel with five 24 h strips and the legend. The stage is the 3:2 main video with the timestamp stamp top-left and the stream chip top-right, plus a column of four registered live thumbnails. A loop bar sits under the video (prev/play/next, Loop 1 h/3 h/24 h, event-tick track, running total, Export). Phone: stamp and video on top, strips below, the loop bar pinned within thumb reach.

**FORM:** Radar loop, grounded candidate 3 of 7 in re-roll round 1 (weather radar loop: timestamped map, intensity scale, loop player). seed:009eb8c22a755385. Raises: running totals (cassette j-card), reference numbers on every export (Factory catalog), whole-tile reflow (Crouwel grid), flat colour as data (zoo map).

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

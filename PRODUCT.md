# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

SvelteKit (adapter-node) + Svelte 5, go2rtc for media, ffmpeg for exports, Caddy for TLS/proxy, Docker Compose on a LAN host (see PLAN.md).

## Users

The owner and a small admin team at the site: technical people who are comfortable with the tool. Most use is occasional checking ("what's happening now?") plus investigating incidents after the fact. They don't need hand-holding, but every action must be quick and unambiguous.

## Product Purpose

A browser-based front end for a WatchGuard NVR-L81 (a rebranded Dahua) that replaces the Windows-only client. It provides live view, timeline playback and clip export on macOS, iPhone, Android and PC. Live view and incident review are **equally important**. Success: nobody needs the Windows client or the NVR's own web UI for day-to-day viewing, finding footage or exporting clips.

## Positioning

Unlike the vendor web UI (plugin-era, desktop-first, settings-heavy) and the Windows client, this app does only the viewing jobs and works properly on a phone over a VPN. It streams the cameras' native H.265 where the browser can play it, and converts on the server where it can't.

## Operating Context

- Devices: **phone on the go** (iPhone/Android, often over a VPN with weaker connectivity) and **laptop/desktop** (Mac or PC in the office). No dedicated wall display.
- Cameras (real names): Office, Hall, Courtyard, Back, Upstairs. 5 of 8 channels are in use; the other channels are empty.
- Recording: continuous, in hourly files, plus motion-event (`VideoMotion`) segments. The timeline should show both.
- Exports are clips shared with others (e.g. police or insurance), so the timestamp and camera name matter.

## Capabilities and Constraints

- Live: substream for the grid, main stream (up to 3072×2048) when focused. Native H.265 is sent where the browser supports it; otherwise go2rtc converts to H.264. Per-stream `codecPolicy` is auto, native or h264.
- Playback: the recording search returns segments and events per channel and day; seeking restarts the stream at a new time. Fast-forward and reverse are not available initially.
- Export: exact time-range clip, remuxed to H.265 MP4 (fast), with an optional H.264 "compatible" re-encode (slow, background job).
- NVR credentials stay on the server; users log in to this app.
- Out of scope: NVR configuration, PTZ (the cameras are fixed), two-way audio.

## Brand Commitments

None. Internal tool; no existing brand.

## Evidence on Hand

Real channel names, resolutions and recording structure from the probe (PLAN.md §2). There are no real screenshots of the camera views in the repo; mockups use labelled placeholders, not invented footage.

## Product Principles

1. Live and review have equal weight: switching between "now" and "then" for the same camera is one action.
2. Time is the main axis of navigation. Every view shows which camera and when, unambiguously.
3. Phones over a VPN are a first-class case: start with the substream, keep the controls reachable with a thumb, and show no heavy chrome.
4. Honest status: show when a stream is converting, buffering, offline or delayed. Never show a frozen frame as if it were live.

## Accessibility & Inclusion

No specific requirement stated. Aim for WCAG AA contrast and keyboard-operable controls on desktop.

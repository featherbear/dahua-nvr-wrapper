# NVR web wrapper: feasibility and plan

Target: WatchGuard NVR-L81 (rebranded Dahua) at `10.4.51.2`.
Goal: live view, recorded playback and clip download in any modern browser (macOS, iOS, Android, Windows), with no Windows-only client.

## 1. What the device exposes (probed 2026-12-14, without credentials)

| Port | Service | Notes |
|------|---------|-------|
| 80 / 443 | Dahua "Web 5.0" React UI | Self-signed cert (`General Device NVR CA`), HSTS on, `X-Frame-Options: SAMEORIGIN` so it **can't be iframed** |
| 554 | RTSP | Digest auth (`realm="Login to 532c55f4…"`) |
| 37777 | Dahua private protocol (used by the Windows client / SDK) | Not needed |
| 80 `/rtspoverwebsocket` | RTSP tunnelled over WebSocket | **Answers `101 Switching Protocols` with `Access-Control-Allow-Origin: *`** |
| 80 `/RPC2_Login`, `/RPC2` | Dahua JSON-RPC (challenge/response login) | Login challenge returned normally |
| 80 `/cgi-bin/*.cgi` | Dahua HTTP API | Digest auth |

What the device's own web bundle shows:

- It already has an "H5" (no-plugin) mode. It pulls RTSP over the WebSocket above and remuxes it to fMP4 for `MediaSource` (the bundle includes `avc1`/`hvc1` MP4 atom writers). Live URLs look like `cam/realmonitor?channel=N&subtype=…`, and playback uses the recorded file's `FilePath` or `vod/playback.xav/`.
- **Download is gated by a capability flag, `b_supportNoPluginDownload` (default `false`).** When it is off, `downloadByFileList` goes through the ActiveX/NPAPI plugin (`WebActiveX.Plugin.5.1.412`). That is why you're told to install the Windows client. It's a limit of the web UI, not of the NVR. The recordings can still be reached over RTSP/HTTP.
- Recording search uses `mediaFileFind.factory.create` / `mediaFileFind.findFile` over RPC2. These are documented Dahua calls we can use from a server.

## 2. Verified with credentials (2026-12-14)

**Device:** NVR-L81, firmware `4.006.0000000.5.R` (build 2026-02-09), web `5.22.0`, 8 remote channels, 5 in use.

| Ch | Name | Camera | Main stream | Sub stream | Audio |
|----|------|--------|-------------|------------|-------|
| 1 | Office | VSIPL-6DIRG-I (Private) | **H.265** 3072×2048 @20 3 Mbps | **H.265** 704×576 @20 512 kbps | G.711A |
| 2 | Hall | JVSWO708-PO300M2 (ONVIF) | **H.265** 1920×1080 @25 | **H.265** 720×480 @25 | G.711µ |
| 3 | Courtyard | VSIPL-6DIRG-I | **H.265** 3072×2048 @20 | **H.265** 704×576 | G.711A |
| 4 | Back | VSIPL-6DIRG-I | **H.265** 3072×2048 @20 | **H.265** 704×576 | G.711A |
| 5 | Upstairs | JVSWO708-PO300M2 | **H.265** 2304×1296 @25 | **H.265** 720×480 | G.711µ |

Recording is continuous (hourly `.dav` files, about 1.4 GB/h per 6 MP channel) plus motion-event files.

| Check | Result |
|-------|--------|
| RPC2 login | ✅ Works. **Gotcha:** the hash must be **uppercase** MD5 (`MD5(user:random:MD5(user:realm:pass))`), even though the web bundle's `hex_md5` suggests lowercase. One failed attempt was spent finding this out. |
| Live RTSP `cam/realmonitor?channel=N&subtype=0/1` | ✅ HEVC + PCM A-law |
| Recording search `mediaFileFind` | ✅ Returns file path, start and end, size, flags (`Timing`/`Event`) and events (`VideoMotion`). Max 1024 per query. |
| Playback RTSP `cam/playback?channel=1&starttime=YYYY_MM_DD_HH_MM_SS&endtime=…` | ✅ HEVC 3072×2048 + A-law |
| Capability flag `b_supportNoPluginDownload` | ✅ **`true`**, backup formats `DAV, MP4` |
| **Time-range download** `/cgi-bin/loadfile.cgi?action=startLoad&channel=1&startTime=…&endTime=…&subtype=0` (Digest auth) | ✅ **Exact clip.** A 30 s request returned 12 MB of raw DHAV and remuxed to a 30.1 s MP4. The first byte arrives in about 0.1 s. |
| Whole-file download `/cgi-bin/RPC_Loadfile/<FilePath>` | ✅ Works, but HTTP Range is **ignored** (always 200 with the full file), so it isn't useful for cutting clips |
| `ffmpeg -f dhav -i x.dav -c:v copy -tag:v hvc1 -c:a aac out.mp4` | ✅ Remux only, no video re-encode. Plays in Safari and QuickTime. |
| Throughput from this Mac | About 1–5 MB/s (the NVR is 2 hops away, ~16 ms) |
| `encode.getConfigCaps` (can substreams be H.264?) | ❌ Not exposed over RPC. Check in the NVR UI under Camera → Encode → Sub Stream. |

## 2b. Feasibility (updated)

| Feature | Verdict | How |
|---------|---------|-----|
| Live view | ✅ Confirmed | RTSP → go2rtc → WebRTC/MSE/HLS |
| Timeline + playback | ✅ Confirmed | `mediaFileFind`, then RTSP `cam/playback` restreamed by go2rtc |
| Clip download as MP4 | ✅ **Confirmed and fast** | `loadfile.cgi` time range, then ffmpeg remux, then stream to the browser. No need for real-time capture. |
| PTZ / snapshot | ✅ Expected (CGI) | Not tested; cameras appear to be fixed |

**Codecs decide the design.** Every stream, including substreams, is H.265. Native H.265 playback:
- ✅ Safari on macOS, iPadOS and iOS 17.1+ (MSE/HLS; WebRTC from Safari 18)
- ✅ Chrome/Edge 136+ on hardware with an HEVC decoder (most Macs and modern PCs and phones)
- ❌ Firefox, and older or low-end Android devices

**Why the stock UI already plays in Firefox:** its H5 player only uses native HEVC (through MSE) when `chrome >= 105 && MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L30.B0"')`. Every other browser gets `/module/videoWorker.worker.js`, which loads Dahua's **WebAssembly software decoder** (`libDecodeSDK.js` + `libDecodeSDK.wasm`) and draws the frames to a `<canvas>`. It works, but it uses a lot of CPU and battery, struggles with several 6 MP tiles, and is proprietary (we shouldn't redistribute it). Separately, Firefox has added native HEVC through platform decoders: desktop from about version 134–137, Android (hardware only) from 137, per MDN. MSE and WebRTC support are unverified, and MDN says WebRTC is not supported.

**Codec strategy: flexible and decided per client automatically.** Cameras can do H.264; the user wants conversion kept as an option.

| Layer | Mechanism |
|-------|-----------|
| NVR | Recommended: substreams set to H.264 (cheap and universal); main stays H.265. Not required. |
| go2rtc | Every stream is defined as **[native RTSP, `ffmpeg:<native>#video=h264`]**. go2rtc negotiates per client: clients that support H.265 get the native stream with zero CPU, and others get the transcode, which ffmpeg starts **only while such a client is watching**. Add `#hardware` when the host has VAAPI/QSV/VideoToolbox. If the source is already H.264, the ffmpeg source is never used. |
| App config | Per stream `codecPolicy`: `auto` (default, as above) · `native` (never transcode) · `h264` (always serve H.264, e.g. for weak phones). There is also a global cap on concurrent main-stream transcodes (default 1; a 6 MP software transcode takes about one or more CPU cores). |
| Browser | go2rtc's player ranks the options: audio+video beats video only, **H.265 beats H.264**, and WebRTC beats MSE, which beats HLS. The app also **sets `mode` per client before connecting**: if `MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L150.B0"')` is true but `RTCRtpReceiver.getCapabilities('video')` lacks H265 (as in Firefox), use `mode="mse"`, so a parallel WebRTC attempt never starts the H.264 transcode. Verified 2026-12-14: **Firefox on the user's Mac returns `true` for hvc1 in MSE**. A user setting can force "compatibility mode" (H.264). |
| Exports | Default: remux as H.265 MP4 (`hvc1`), which is instant. Option: an "H.264 (compatible)" re-encode as a background job with progress. |
| Client WASM decode | **Not planned.** It would copy the stock UI's approach; server transcode covers the same browsers without the CPU and battery cost on phones. Revisit only if the server host is too weak to transcode. |

Audio: G.711 goes to WebRTC natively (PCMA/PCMU); for MSE/HLS go2rtc repackages it as FLAC. Exports convert it to AAC.

## 3. Architecture

```
 Browser (Mac / iPhone / Android / PC)
        │  HTTPS (single origin)
        ▼
 ┌──────────── Caddy (TLS, reverse proxy) ────────────┐
 │  /            → SvelteKit app (adapter-node)       │
 │  /stream/*    → go2rtc (WebRTC signalling, MSE WS, │
 │                 HLS), after the app's auth check   │
 └────────────────────────────────────────────────────┘
        │                         │
  SvelteKit server            go2rtc + ffmpeg
  - own user login/session    - RTSP pull from NVR
  - RPC2 session to NVR       - WebRTC/MSE/HLS out
    (holds NVR creds)         - on-demand playback streams
  - recording search API
  - download job → ffmpeg
        │                         │
        └──────── LAN ────────────┘
                  ▼
            NVR 10.4.51.2 (RTSP 554, HTTP 80)
```

Key decisions:

- **Use a restreamer instead of writing our own video stack.** go2rtc handles RTSP, Dahua quirks, WebRTC/MSE/HLS negotiation and codec filtering per client. Reimplementing Dahua's RTSP-over-WS + fMP4 remux in the browser is possible (the stock UI does it), but it gives MSE-only playback, which iPhones before iOS 17.1 can't play, and every browser would need the NVR credentials.
- **NVR credentials never reach the browser.** The server holds them in `.env`. The browser only ever authenticates to our app.
- **Create a dedicated NVR user** with Live + Playback (+ Backup/Download) rights only, not `admin`.
- **Run on the LAN, next to the NVR.** A small Linux box, NAS or VM running `docker compose` (caddy, app, go2rtc). For phones away from the site, use a VPN or Tailscale. Do **not** port-forward the NVR or the app to the internet.

## 4. SvelteKit or Nitro?

**Recommendation: SvelteKit (adapter-node) on its own. Don't add Nitro.**

- SvelteKit doesn't run on Nitro (Nuxt, SolidStart and TanStack Start do). Adding Nitro would mean a second server process and a separate API project next to a Svelte SPA, with no gain for this workload.
- The server-side work is small: login and sessions, a typed proxy around a few RPC2/CGI calls, starting download jobs and streaming the file back. SvelteKit's `hooks.server.ts`, `+server.ts` endpoints, form actions and `load` cover all of it, with end-to-end types in one codebase.
- The hard parts are video and WebSockets, and **neither runs in Node**. go2rtc serves the media and its own WebSocket/WebRTC signalling, and Caddy reverse-proxies it. Nitro's main advantages here, built-in WebSocket handlers (`defineWebSocketHandler`) and `routeRules.proxy` with `ws: true`, would duplicate what Caddy and go2rtc already do. The SvelteKit docs I checked don't show stable first-class WebSocket routes for adapter-node, but this design doesn't need them.
- **When Nitro would be worth it:** if you later want a standalone API for other clients (a native app or Home Assistant), or Node-side WebSocket fan-out such as live NVR event and alarm push to many clients. Even then, a long-poll or SSE endpoint in SvelteKit (`text/event-stream`) is usually enough for alarms.

## 5. Build plan

**Phase 0: verify with credentials ✅ done 2026-12-14** (see §2)
- Download uses path A (`loadfile.cgi` time range plus remux).
- Codecs: the cameras offer H.264. The app supports both, with automatic per-client transcoding (see §2b codec strategy).
- Create a dedicated low-privilege NVR user before deploying; `.env` currently uses admin.

**Phase 1: live view MVP**
- `docker compose` with caddy, go2rtc and a SvelteKit skeleton.
- go2rtc streams generated from the channel list (`chN_sub`, `chN_main`).
- Svelte: login page, responsive camera grid (1/4/9/16), fullscreen tile that switches to the main stream, using go2rtc's `video-stream` web component or a thin Svelte wrapper around its WebRTC/MSE client.
- PWA manifest so it can be added to the iPhone/Android home screen.

**Phase 2: playback**
- Server: `GET /api/recordings?ch=&date=` wraps `mediaFileFind`, which returns segments plus event types (motion, alarm).
- Svelte: 24-hour timeline scrubber with event markers. Clicking it registers a temporary go2rtc stream for `cam/playback?…starttime=` and plays it. Includes a date picker, synced multi-channel playback (stretch goal) and a frame snapshot.

**Phase 3: download**
- Server: `POST /api/exports {ch, start, end}` streams `loadfile.cgi` (Digest auth) into `ffmpeg -f dhav -i pipe: -c:v copy -tag:v hvc1 -c:a aac -movflags +faststart` and reports progress over SSE. `GET /api/exports/:id` streams the MP4 with `Content-Disposition`.
- Housekeeping: cap the number of concurrent jobs, delete temp files after N hours, and enforce a maximum clip length.

**Phase 4: hardening**
- App users (one or more, bcrypt in SQLite or env), session cookies, rate-limited login.
- Audit log of who viewed or exported what (for CCTV compliance).
- Health check against the NVR, reconnect handling, and errors in the UI when a channel is offline.

## 6. Stack summary

- **Frontend:** Svelte 5 + SvelteKit, Tailwind (optional), go2rtc's player for video
- **Server:** SvelteKit `adapter-node` (Node LTS); Dahua RPC2 client of about 150 lines (MD5 challenge login, keep-alive, `mediaFileFind`)
- **Media:** go2rtc (restream), ffmpeg (download remux/transcode)
- **Edge:** Caddy (automatic local TLS, reverse proxy, WebSocket passthrough)
- **Deploy:** Docker Compose on a LAN host; Tailscale/VPN for remote phones

## 7. As built (2026-12-14)

Phases 1–3 and most of phase 4 are built and verified against the real NVR. Where the build differs from the plan above:

- **Transport is MSE first, then HLS; no WebRTC.** `<cam-stream>` (`app/src/lib/player.ts`) extends go2rtc's `VideoRTC` with `mode = 'mse,hls'`. The "Compatible H.264" toggle hides H.265 from the codec offer, so go2rtc serves its ffmpeg H.264 source. Each stream has two sources: `[rtsp://…, ffmpeg:<name>#video=h264]`.
- **go2rtc needs its RTSP server on loopback** (`127.0.0.1:8554`) because the `ffmpeg:` fallback source reads from it. Turning RTSP off breaks the H.264 fallback.
- **The NVR records only the main stream.** Substream playback returns 404, so replay always uses the main stream (3072×2048 H.265, about 4 Mbit/s), on phones too.
- **The app re-registers live streams** whenever go2rtc has lost them (one cheap check, cached for 15 s), so restarting go2rtc needs no app restart.
- **Activity strips** come from `mediaFileFind` with event flags: 96 bins of 15 minutes, coloured by seconds of motion (see `app/src/lib/activity.ts`).
- **Exports use `loadfile.cgi` piped into ffmpeg.** H.265 is a stream copy, and H.264 is re-encoded with libx264 veryfast. Progress is shown by polling, not SSE. The NVR cuts at its own recording boundaries, so a clip can be a second shorter than requested.
- **Sign-in** uses scrypt hashes in `APP_USERS`, created with `pnpm hash-password`. Sessions are HMAC-signed cookies with no database. Caddy `forward_auth` gates the go2rtc websocket, and the rest of go2rtc returns 404 to the outside.
- **Synced replay ("All cameras" in Review):** each camera gets its own NVR replay session, all from the same moment. The NVR takes 3 to 12 s to start each one, so the faster tiles pause briefly until they line up, checked every 2 s. Measured: tiles that started 4.7 s apart were within 0.25 s after one check. For this to work, go2rtc's player is patched (marked `camera-app patch` in `vendor/video-rtc.js`) so replay tiles don't race ahead to the newest buffered frame.
- **Replay clock accuracy:** native H.265 replay is consistent with the NVR's own times (the burned-in camera clock reads about 1 s ahead, the same as in exports). The converted H.264 path joins 0 to 2 s late, and the amount varies, so the replay clock shows "≈" there.
- **NVR replay limit:** about 6 simultaneous replays work reliably. Beyond that some fail (6 of 8, then 7 of 10). Tiles explain the failure and offer Retry.
- **Review column:** on desktop the other cameras beside the replay follow the replay time (5 NVR playback sessions with 5 cameras). "All cameras" switches between that column and an equal grid without restarting. The phone replays one camera unless "All cameras" is on.
- **Stream reuse:** a tile keeps its current picture until a changed stream is playing. Live players stay connected for 60 s after leaving a page (up to 8), so the next page reuses them instead of reconnecting. Replay players are always closed.
- **Not built yet:** an audit log of who viewed or exported what, snapshots, and a limit on concurrent export jobs.

### Running it

Development (from `app/`): run `pnpm go2rtc` in one terminal and `pnpm dev` in another, then open http://localhost:5173. With `APP_USERS` empty you are signed in automatically as "dev".

Docker (from `deploy/`): `docker compose --env-file ../.env up -d --build`. Set `APP_USERS`, `APP_SESSION_SECRET` and `SITE_ADDRESS` first (see `.env.example`).

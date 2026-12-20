// Minimal typing for go2rtc's vendored player (www/video-rtc.js @ v1.10.0).
export class VideoRTC extends HTMLElement {
	mode: string;
	media: string;
	background: boolean;
	video: HTMLVideoElement | null;
	wsState: number;
	src: string | URL;
	onmessage: Record<string, (msg: { type: string; value: string }) => void>;
	codecs(isSupported: (type: string) => boolean): string;
	oninit(): void;
	onopen(): boolean;
	onclose(): boolean;
}

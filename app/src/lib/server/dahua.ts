import { createHash, randomBytes } from 'node:crypto';
import { config } from './config.ts';
import type { RecordingFile } from '../activity.ts';

const md5 = (s: string) => createHash('md5').update(s).digest('hex');
const MD5 = (s: string) => md5(s).toUpperCase();

interface RpcResponse<T = unknown> {
	id: number;
	result: unknown;
	params?: T;
	error?: { code: number; message: string };
	session?: string;
}

const SESSION_ERRORS = new Set([287637504, 287637505, 268632079]);

/**
 * Minimal Dahua JSON-RPC (RPC2) client. Login uses the classic challenge:
 * MD5(user:random:MD5(user:realm:pass)), uppercase hex (lowercase is rejected by this firmware).
 */
class DahuaRpc {
	private session: string | null = null;
	private id = 0;
	private loginPromise: Promise<void> | null = null;
	private keepAlive: NodeJS.Timeout | null = null;
	private base = `http://${config.nvr.host}`;

	private async post<T>(path: string, body: object): Promise<RpcResponse<T>> {
		const res = await fetch(this.base + path, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(20_000)
		});
		if (!res.ok) throw new Error(`NVR HTTP ${res.status} on ${path}`);
		return (await res.json()) as RpcResponse<T>;
	}

	private async doLogin() {
		const { user, pass } = config.nvr;
		const challenge = await this.post<{ random: string; realm: string; encryption?: string }>('/RPC2_Login', {
			method: 'global.login',
			params: { userName: user, password: '', clientType: 'Web3.0', loginType: 'Direct' },
			id: ++this.id
		});
		const p = challenge.params;
		if (!p?.random || !p.realm) throw new Error('NVR login: no challenge returned');
		const password = MD5(`${user}:${p.random}:${MD5(`${user}:${p.realm}:${pass}`)}`);
		const res = await this.post('/RPC2_Login', {
			method: 'global.login',
			params: {
				userName: user,
				password,
				clientType: 'Web3.0',
				authorityType: 'Default',
				passwordType: p.encryption ?? 'Default'
			},
			id: ++this.id,
			session: challenge.session
		});
		if (!res.result) {
			// Do not retry automatically: repeated failures lock the NVR account.
			throw new Error(`NVR login failed: ${res.error?.message ?? 'unknown error'}`);
		}
		this.session = res.session ?? challenge.session ?? null;
		this.keepAlive ??= setInterval(() => {
			this.call('global.keepAlive', { timeout: 300, active: true }).catch(() => {});
		}, 60_000);
	}

	private login() {
		this.loginPromise ??= this.doLogin().finally(() => {
			this.loginPromise = null;
		});
		return this.loginPromise;
	}

	async call<T = unknown>(method: string, params: unknown = null, object?: number): Promise<RpcResponse<T>> {
		if (!this.session) await this.login();
		const send = () =>
			this.post<T>('/RPC2', { method, params, id: ++this.id, session: this.session, ...(object !== undefined ? { object } : {}) });
		let res = await send();
		if (!res.result && res.error && SESSION_ERRORS.has(res.error.code)) {
			this.session = null;
			await this.login();
			res = await send();
		}
		return res;
	}

	async result<T = unknown>(method: string, params: unknown = null, object?: number): Promise<RpcResponse<T>> {
		const res = await this.call<T>(method, params, object);
		if (res.result === false || res.error) throw new Error(`${method}: ${res.error?.message ?? 'failed'}`);
		return res;
	}
}

export const rpc = new DahuaRpc();

// ---------- typed helpers ----------

export interface StreamInfo {
	codec: string;
	width: number;
	height: number;
	fps: number;
	kbps: number;
}
export interface Camera {
	channel: number; // 1-based
	name: string;
	model: string | null;
	main: StreamInfo;
	sub: StreamInfo;
}

let cameraCache: { at: number; cams: Camera[] } | null = null;

function streamInfo(fmt: { Video?: Record<string, unknown> } | undefined): StreamInfo {
	const v = (fmt?.Video ?? {}) as Record<string, number | string>;
	return {
		codec: String(v.Compression ?? 'unknown'),
		width: Number(v.Width ?? 0),
		height: Number(v.Height ?? 0),
		fps: Number(v.FPS ?? 0),
		kbps: Number(v.BitRate ?? 0)
	};
}

export async function getCameras(): Promise<Camera[]> {
	if (cameraCache && Date.now() - cameraCache.at < 5 * 60_000) return cameraCache.cams;
	const [titles, encode, remote] = await Promise.all([
		rpc.result<{ table: { Name: string }[] }>('configManager.getConfig', { name: 'ChannelTitle' }),
		rpc.result<{ table: { MainFormat: object[]; ExtraFormat: object[] }[] }>('configManager.getConfig', { name: 'Encode' }),
		rpc.result<{ table: Record<string, { Enable?: boolean; DeviceType?: string }> }>('configManager.getConfig', {
			name: 'RemoteDevice'
		})
	]);
	const remoteByIndex = new Map<number, { Enable?: boolean; DeviceType?: string }>();
	for (const [key, dev] of Object.entries(remote.params?.table ?? {})) {
		const m = /_(\d+)$/.exec(key);
		if (m) remoteByIndex.set(Number(m[1]), dev);
	}
	const cams: Camera[] = [];
	(titles.params?.table ?? []).forEach((t, i) => {
		const dev = remoteByIndex.get(i);
		if (!dev?.Enable) return;
		const enc = encode.params?.table?.[i];
		cams.push({
			channel: i + 1,
			name: t.Name,
			model: dev.DeviceType ?? null,
			main: streamInfo(enc?.MainFormat?.[0] as never),
			sub: streamInfo(enc?.ExtraFormat?.[0] as never)
		});
	});
	cameraCache = { at: Date.now(), cams };
	return cams;
}

export async function getNvrTime(): Promise<string> {
	const res = await rpc.result<{ time: string }>('global.getCurrentTime');
	return res.params!.time;
}

/** All recording files (continuous and event) for a channel between two NVR times. */
export async function findFiles(channel: number, start: string, end: string): Promise<RecordingFile[]> {
	const create = await rpc.result('mediaFileFind.factory.create');
	const obj = create.result as number;
	const files: RecordingFile[] = [];
	try {
		const cond = {
			Channel: channel - 1,
			StartTime: start,
			EndTime: end,
			Types: ['dav'],
			Flags: ['Timing', 'Event', 'Event2', 'Manual', 'Marker'],
			Events: null,
			VideoStream: 'Main'
		};
		const found = await rpc.call('mediaFileFind.findFile', { condition: cond }, obj);
		if (!found.result) return files; // no recordings in range
		for (let i = 0; i < 50; i++) {
			const next = await rpc.call<{ found: number; infos?: RecordingFile[] }>('mediaFileFind.findNextFile', { count: 100 }, obj);
			const infos = next.params?.infos ?? [];
			files.push(...infos);
			if (!next.result || infos.length < 100) break;
		}
	} finally {
		await rpc.call('mediaFileFind.close', null, obj).catch(() => {});
		await rpc.call('mediaFileFind.destroy', null, obj).catch(() => {});
	}
	return files;
}

// ---------- HTTP Digest (for the CGI download endpoint) ----------

function parseChallenge(header: string) {
	const out: Record<string, string> = {};
	for (const m of header.matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g)) out[m[1].toLowerCase()] = m[2] ?? m[3];
	return out;
}

/** GET a CGI URL on the NVR with Digest auth; returns the streaming Response. */
export async function digestGet(pathAndQuery: string, signal?: AbortSignal): Promise<Response> {
	const url = `http://${config.nvr.host}${pathAndQuery}`;
	const first = await fetch(url, { signal });
	if (first.status !== 401) return first;
	await first.body?.cancel();
	const ch = parseChallenge(first.headers.get('www-authenticate') ?? '');
	const { user, pass } = config.nvr;
	const nc = '00000001';
	const cnonce = randomBytes(8).toString('hex');
	const ha1 = md5(`${user}:${ch.realm}:${pass}`);
	const ha2 = md5(`GET:${pathAndQuery}`);
	const response = ch.qop ? md5(`${ha1}:${ch.nonce}:${nc}:${cnonce}:auth:${ha2}`) : md5(`${ha1}:${ch.nonce}:${ha2}`);
	const auth =
		`Digest username="${user}", realm="${ch.realm}", nonce="${ch.nonce}", uri="${pathAndQuery}", ` +
		`algorithm=MD5, response="${response}"` +
		(ch.qop ? `, qop=auth, nc=${nc}, cnonce="${cnonce}"` : '') +
		(ch.opaque ? `, opaque="${ch.opaque}"` : '');
	return fetch(url, { headers: { authorization: auth }, signal });
}

export function rtspUrl(path: string): string {
	const { user, pass, host, rtspPort } = config.nvr;
	return `rtsp://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${rtspPort}/${path}`;
}

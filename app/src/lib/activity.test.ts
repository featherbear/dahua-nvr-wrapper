import { describe, expect, it } from 'vitest';
import { binsFor, eventsFrom, levelFor, BINS_PER_DAY } from './activity.ts';
import { duration, formatNvr, parseNvr, rtspTime } from './time.ts';

describe('time', () => {
	it('round-trips NVR wall-clock strings', () => {
		const t = '2026-12-13 21:28:11';
		expect(formatNvr(parseNvr(t))).toBe(t);
		expect(rtspTime(parseNvr(t))).toBe('2026_12_13_21_28_11');
	});
	it('formats durations without middots', () => {
		expect(duration(20)).toBe('20 s');
		expect(duration(64)).toBe('1 m 4 s');
		expect(duration(7380)).toBe('2 h 3 m');
	});
});

describe('activity', () => {
	const day = '2026-12-13';
	const files = [
		{ StartTime: '2026-12-13 00:00:00', EndTime: '2026-12-13 12:00:00', Flags: ['Timing'] },
		{ StartTime: '2026-12-13 14:00:00', EndTime: '2026-12-13 22:00:00', Flags: ['Timing'] },
		{ StartTime: '2026-12-13 21:28:11', EndTime: '2026-12-13 21:28:31', Flags: ['Event'], Events: ['VideoMotion'] },
		{ StartTime: '2026-12-13 21:28:31', EndTime: '2026-12-13 21:28:40', Flags: ['Event'], Events: ['VideoMotion'] }
	];

	it('maps seconds to levels', () => {
		expect([0, 5, 20, 45, 120, 400].map(levelFor)).toEqual([0, 1, 2, 3, 4, 5]);
	});

	it('merges adjacent motion files', () => {
		const ev = eventsFrom(files);
		expect(ev).toHaveLength(1);
		expect(ev[0]).toMatchObject({ start: '2026-12-13 21:28:11', end: '2026-12-13 21:28:40', seconds: 29, label: 'Motion' });
	});

	it('marks gaps, motion and future bins', () => {
		const bins = binsFor(day, files, '2026-12-13 21:40:00');
		expect(bins).toHaveLength(BINS_PER_DAY);
		expect(bins[0]).toBe(0); // recorded, no motion
		expect(bins[12 * 4 + 1]).toBe(-1); // 12:15 no recording
		expect(bins[21 * 4 + 1]).toBe(2); // 21:15-21:30 has 29 s of motion
		expect(bins[21 * 4 + 3]).toBe(-2); // 21:45 is in the future
	});
});

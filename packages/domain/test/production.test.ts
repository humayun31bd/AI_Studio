import { describe, expect, it } from 'vitest';
import { cuesFromScript, diffBlocks, fitPlan, parseSrt, scriptWarnings, splitLines, toSrt, toVtt, totalDuration, voText, type ScriptBlock } from '../src/production';

const B = (vo: string, d: number, extra: Partial<ScriptBlock> = {}): ScriptBlock => ({ scene: 's', vo, on_screen: '', broll: '', duration_s: d, ...extra });

describe('script rules', () => {
  it('totals and VO text', () => {
    expect(totalDuration([B('a', 3.5), B('b', 4)])).toBe(7.5);
    expect(voText([B(' হ্যালো ', 1), B('', 1), B('bye', 1)])).toBe('হ্যালো\n\nbye');
  });

  it('warns on long VO, off-target total and forbidden words', () => {
    const long = 'এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো';
    const w = scriptWarnings([B(long, 2), B('সেরা দাম গ্যারান্টি', 3)], 'bn', { targetS: 30, forbidden: ['গ্যারান্টি', ' '] });
    expect(w.some((x) => x.startsWith('block 1'))).toBe(true);
    expect(w.some((x) => x.startsWith('total'))).toBe(true);
    expect(w).toContain('forbidden word: গ্যারান্টি');
    expect(scriptWarnings([B('short line', 3)], 'en', { targetS: 3 })).toEqual([]);
  });

  it('diffs blocks', () => {
    const a = [B('x', 1), B('y', 2)];
    const b = [B('x', 1), B('y2', 2), B('z', 1)];
    expect(diffBlocks(a, b).map((d) => d.kind)).toEqual(['same', 'changed', 'added']);
    expect(diffBlocks(a, b)[1]!.fields).toEqual(['vo']);
    expect(diffBlocks(b, a)[2]!.kind).toBe('removed');
  });
});

describe('captions', () => {
  it('splits lines at max chars and sentence ends', () => {
    const l = splitLines('আমাদের নতুন অফার এসেছে। এখনই অর্ডার করুন এবং পান বিশেষ ছাড় সব পণ্যে', 24);
    expect(l.every((x) => x.length <= 24)).toBe(true);
    expect(l[0]).toBe('আমাদের নতুন অফার এসেছে।');
  });

  it('times cues inside each block and keeps order', () => {
    const c = cuesFromScript([B('one two three four five six seven eight nine ten eleven twelve thirteen', 4), B('next', 2)], 20);
    expect(c[0]!.start).toBe(0);
    const firstBlockEnd = c.filter((x) => x.end <= 4.0001).at(-1)!.end;
    expect(firstBlockEnd).toBeCloseTo(4, 3);
    expect(c.at(-1)).toMatchObject({ start: 4, end: 6, text: 'next' });
    for (let i = 1; i < c.length; i++) expect(c[i]!.start).toBeGreaterThanOrEqual(c[i - 1]!.end - 1e-9);
  });

  it('SRT/VTT round trip', () => {
    const cues = [{ start: 0, end: 1.5, text: 'হ্যালো' }, { start: 61.25, end: 3725.001, text: 'two\nlines' }];
    const srt = toSrt(cues);
    expect(srt).toContain('00:01:01,250 --> 01:02:05,001');
    expect(parseSrt(srt)).toEqual(cues);
    expect(toVtt(cues).startsWith('WEBVTT')).toBe(true);
    expect(toVtt(cues)).toContain('00:00:01.500');
  });
});

describe('aspect fit', () => {
  it('pads/blurs landscape into vertical, centred, even sizes', () => {
    const p = fitPlan({ w: 1920, h: 1080 }, '9:16', 'blur');
    expect(p).toMatchObject({ W: 1080, H: 1920, w: 1080, h: 608, x: 0, y: 656, cropped: false });
  });
  it('crops to fill', () => {
    const p = fitPlan({ w: 1920, h: 1080 }, '1:1', 'crop');
    expect(p.h).toBe(1080);
    expect(p.w).toBe(1920);
    expect(p.cropped).toBe(true);
  });
});

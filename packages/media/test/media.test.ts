import { describe, expect, it } from 'vitest';
import { mkdtempSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cuesFromScript, toSrt } from '@ams/domain';
import { burnCaptions, ffmpeg, makeTestVideo, probe, resize } from '../src';

const dir = mkdtempSync(path.join(tmpdir(), 'ams-media-'));

/** Mean luma of a bottom strip of one frame: captions (white with outline) change it. */
async function bottomStripSignature(file: string, at: number) {
  const out = path.join(dir, `f-${Math.random().toString(36).slice(2)}.gray`);
  await ffmpeg(['-y', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'crop=iw:ih/5:0:ih*4/5,scale=64:16,format=gray', '-f', 'rawvideo', out]);
  const { readFileSync } = await import('node:fs');
  return [...readFileSync(out)];
}

describe('ffmpeg media', { timeout: 120_000 }, () => {
  it('makes, probes and resizes a landscape video to 9:16 / 1:1 / 4:5', async () => {
    const src = await makeTestVideo(path.join(dir, 'src.mp4'), { seconds: 2 });
    const p = await probe(src);
    expect(p).toMatchObject({ w: 1280, h: 720, hasAudio: true, isVideo: true });
    expect(p.durationS).toBeGreaterThan(1.5);
    for (const [a, w, h] of [['9:16', 1080, 1920], ['1:1', 1080, 1080], ['4:5', 1080, 1350]] as const) {
      const r = await resize(src, dir, a, a === '1:1' ? 'crop' : a === '4:5' ? 'pad' : 'blur');
      const q = await probe(r.path);
      expect([q.w, q.h, q.hasAudio]).toEqual([w, h, true]);
    }
  });

  it('resizes an image', async () => {
    const img = path.join(dir, 'img.png');
    await ffmpeg(['-y', '-f', 'lavfi', '-i', 'testsrc=size=800x600', '-frames:v', '1', img]);
    const r = await resize(img, dir, '9:16', 'blur');
    expect(r.mime).toBe('image/jpeg');
    expect(await probe(r.path)).toMatchObject({ w: 1080, h: 1920 });
  });

  it('burns Bangla captions (pixels change only while a cue is on screen)', async () => {
    const src = await makeTestVideo(path.join(dir, 'cap-src.mp4'), { seconds: 3, plain: true });
    const srt = toSrt(cuesFromScript([{ scene: '', vo: 'ঈদ মোবারক! বিশেষ ছাড়', on_screen: '', broll: '', duration_s: 1.5 }]));
    const out = path.join(dir, 'cap-out.mp4');
    await burnCaptions(src, srt, out);
    await ffmpeg(['-y', '-ss', '0.7', '-i', out, '-frames:v', '1', path.join(tmpdir(), 'ams-caption-check.png')]);
    expect(existsSync(out) && statSync(out).size > 10_000).toBe(true);
    const diff = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(x - b[i]!)));
    const withCap = diff(await bottomStripSignature(src, 0.7), await bottomStripSignature(out, 0.7));
    const noCap = diff(await bottomStripSignature(src, 2.5), await bottomStripSignature(out, 2.5));
    expect(withCap).toBeGreaterThan(60);
    expect(noCap).toBeLessThan(15);
  });
});

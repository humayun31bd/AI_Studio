/** fal.ai image generation (sync endpoint). Key: FAL_KEY ("id:secret"). Docs: https://docs.fal.ai */
export class FalError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const falConfigured = () => !!process.env.FAL_KEY;

/** Models offered in the UI. schnell is cheap/fast; dev/pro are higher quality. */
export const IMAGE_MODELS = ['fal-ai/flux/schnell', 'fal-ai/flux/dev', 'fal-ai/flux-pro/v1.1'] as const;
export type ImageModel = (typeof IMAGE_MODELS)[number];

export interface FalImage {
  url: string;
  width?: number;
  height?: number;
  content_type?: string;
}

export async function generateImages(opts: { prompt: string; width: number; height: number; n?: number; model?: ImageModel; seed?: number }): Promise<FalImage[]> {
  const k = process.env.FAL_KEY;
  if (!k) throw new FalError(503, 'FAL_KEY is not configured');
  const model = IMAGE_MODELS.includes(opts.model as ImageModel) ? opts.model! : 'fal-ai/flux/schnell';
  const r = await fetch(`https://fal.run/${model}`, {
    method: 'POST',
    headers: { Authorization: `Key ${k}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: opts.prompt,
      image_size: { width: opts.width, height: opts.height },
      num_images: Math.min(4, Math.max(1, opts.n ?? 1)),
      enable_safety_checker: true,
      ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
    }),
  });
  if (!r.ok) throw new FalError(r.status, `fal ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = (await r.json()) as { images?: FalImage[] };
  if (!j.images?.length) throw new FalError(502, 'fal returned no images');
  return j.images;
}

/** Download a generated file (fal URLs expire, so files are copied to our disk immediately). */
export async function download(url: string, maxBytes = 50 * 1024 * 1024): Promise<{ buf: Buffer; type: string }> {
  if (!/^https:\/\//.test(url)) throw new FalError(400, 'unexpected image url');
  const r = await fetch(url);
  if (!r.ok) throw new FalError(r.status, `download ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new FalError(413, 'image too large');
  return { buf, type: r.headers.get('content-type') || 'image/jpeg' };
}

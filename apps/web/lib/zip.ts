import { createReadStream } from 'node:fs';

/**
 * Minimal streaming ZIP writer (store, no compression: media files are already compressed).
 * Uses data descriptors so files are read once and never buffered whole. UTF-8 names (Bangla ok).
 * Limit: total < 4 GiB (no ZIP64), enforced by the caller.
 */
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

export const ZIP_MAX_BYTES = 4 * 1024 ** 3 - 64 * 1024 ** 2;

export interface ZipEntry {
  name: string;
  path: string;
  mtime?: Date;
}

function dosTime(d: Date) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

/** Async generator of zip chunks. */
export async function* zipChunks(entries: ZipEntry[]): AsyncGenerator<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0;
  const used = new Set<string>();
  for (const e of entries) {
    const base = e.name.replace(/[\\/:*?"<>|]+/g, '_');
    let name = base;
    for (let i = 2; used.has(name); i++) name = base.replace(/(\.[^.]*)?$/, ` (${i})$1`);
    used.add(name);
    const nameBuf = Buffer.from(name, 'utf8');
    const { time, date } = dosTime(e.mtime ?? new Date());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0808, 6); // bit 3 data descriptor + bit 11 UTF-8
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt16LE(nameBuf.length, 26);
    yield local;
    yield nameBuf;
    const start = offset;
    offset += 30 + nameBuf.length;
    let crc = 0;
    let size = 0;
    for await (const chunk of createReadStream(e.path, { highWaterMark: 1 << 20 })) {
      const b = chunk as Buffer;
      crc = crc32(b, crc);
      size += b.length;
      yield b;
    }
    offset += size;
    if (offset > ZIP_MAX_BYTES) throw new Error('zip too large');
    const desc = Buffer.alloc(16);
    desc.writeUInt32LE(0x08074b50, 0);
    desc.writeUInt32LE(crc, 4);
    desc.writeUInt32LE(size, 8);
    desc.writeUInt32LE(size, 12);
    yield desc;
    offset += 16;
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0808, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(size, 20);
    cd.writeUInt32LE(size, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(start, 42);
    central.push(cd, nameBuf);
  }
  const cdBuf = Buffer.concat(central);
  yield cdBuf;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  yield end;
}

export function zipStream(entries: ZipEntry[]): ReadableStream<Uint8Array> {
  const it = zipChunks(entries);
  return new ReadableStream({
    async pull(ctrl) {
      try {
        const { value, done } = await it.next();
        if (done) ctrl.close();
        else ctrl.enqueue(value);
      } catch (e) {
        ctrl.error(e);
      }
    },
    async cancel() {
      await it.return(undefined);
    },
  });
}

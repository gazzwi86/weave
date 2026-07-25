/**
 * Minimal deterministic ustar writer.
 *
 * Node 24 has no built-in tar writer and nothing in `node_modules` writes tar, so
 * this is ~50 lines instead of a dependency. It is also the *shorter* option: every
 * tar library defaults to real mtimes, real uid/gid and the caller's umask, so using
 * one would mean overriding all of that per entry anyway — and a stray mtime is
 * exactly the byte that breaks the walk-away diff guarantee.
 *
 * Everything variable is pinned: mtime/uid/gid 0, fixed mode, empty uname/gname,
 * entries sorted by name. No gzip — the gzip header carries an mtime field, and an
 * uncompressed `.tar` has no such liability.
 */

const BLOCK = 512;
const NAME_MAX = 100;

export interface TarEntry {
  name: string;
  data: Buffer;
}

function octal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, "0") + "\0";
}

// utf8, not ascii: a wiki page path is user data and may be non-ASCII, and `ascii`
// masks each code unit to its low byte — silently mangling the name in the archive.
function writeField(header: Buffer, offset: number, value: string): void {
  header.write(value, offset, "utf8");
}

/**
 * ustar header. The checksum is computed over the header with the checksum field
 * itself filled with SPACES — the classic hand-rolled-tar bug is computing it over
 * zeros, which produces an archive `tar` rejects.
 */
// ponytail: the ustar name field is 100 bytes and this THROWS past it, failing the
// whole export — harsh for a walk-away guarantee, since `wiki/` already eats 5 of
// them. Ceiling: a wiki page path over ~95 bytes. Upgrade path when a customer hits
// it: fill the ustar `prefix` field at offset 345, which splits a path across the
// two fields and raises the limit to 255 without leaving ustar.
function header(entry: TarEntry): Buffer {
  const nameBytes = Buffer.byteLength(entry.name, "utf8");
  if (nameBytes > NAME_MAX) {
    throw new Error(
      `tar entry name too long (${String(nameBytes)} > 100): ${entry.name}`,
    );
  }
  const buf = Buffer.alloc(BLOCK);
  writeField(buf, 0, entry.name);
  writeField(buf, 100, octal(0o644, 8)); // mode
  writeField(buf, 108, octal(0, 8)); // uid
  writeField(buf, 116, octal(0, 8)); // gid
  writeField(buf, 124, octal(entry.data.length, 12)); // size
  writeField(buf, 136, octal(0, 12)); // mtime — pinned to the epoch, never now()
  buf.fill(" ", 148, 156); // checksum placeholder
  writeField(buf, 156, "0"); // typeflag: regular file
  writeField(buf, 257, "ustar\0"); // magic
  writeField(buf, 263, "00"); // version
  let sum = 0;
  for (const byte of buf) sum += byte;
  writeField(buf, 148, `${sum.toString(8).padStart(6, "0")}\0 `);
  return buf;
}

function pad(data: Buffer): Buffer {
  const remainder = data.length % BLOCK;
  return remainder === 0 ? Buffer.alloc(0) : Buffer.alloc(BLOCK - remainder);
}

/**
 * Packs `entries` into a ustar archive, sorted by name.
 *
 * ponytail: the whole archive is built in memory. Ceiling: a published version whose
 * TTL + wiki bundle exceeds a few hundred MB will pressure the heap, since the
 * Buffer and its S3 body are the same bytes. Upgrade path when a customer graph gets
 * that big: emit the same header blocks through a Readable and hand that to
 * `Upload` from `@aws-sdk/lib-storage` for a multipart streaming PUT — the header
 * layout above does not change.
 */
export function tar(entries: readonly TarEntry[]): Buffer {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : 1));
  const blocks = sorted.flatMap((e) => [header(e), e.data, pad(e.data)]);
  // Two zero blocks mark end-of-archive.
  return Buffer.concat([...blocks, Buffer.alloc(BLOCK * 2)]);
}

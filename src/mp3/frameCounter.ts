import { HEADER_SIZE, parseFrameHeader } from "./frameHeader.js";

const ID3V2_HEADER_SIZE = 10;

/**
 * Counts MPEG-1 Layer III frames from a stream of chunks.
 *
 * Usage: call `push(chunk)` for every chunk as it arrives, then `finish()`.
 * Memory stays small whatever the file size: between chunks it keeps only a
 * few leftover bytes, how many bytes are still to be skipped, and the count.
 */
export class FrameCounter {
  /** Bytes from the end of the last chunk that could not be read yet (e.g. half a header). */
  private leftover: Uint8Array = new Uint8Array(0);
  /** Bytes still to jump over because a frame or tag ran past the end of a chunk. */
  private bytesToSkip = 0;
  private frameCount = 0;
  private checkedForId3 = false;
  private sawFirstFrame = false;

  push(chunk: Uint8Array): void {
    const data = this.leftover.length > 0 ? concat(this.leftover, chunk) : chunk;
    let pos = 0;

    // Finish a jump that started in an earlier chunk.
    if (this.bytesToSkip > 0) {
      const skipped = Math.min(this.bytesToSkip, data.length);
      this.bytesToSkip -= skipped;
      pos += skipped;
      if (this.bytesToSkip > 0) {
        this.leftover = new Uint8Array(0);
        return;
      }
    }

    if (!this.checkedForId3) {
      if (data.length - pos < ID3V2_HEADER_SIZE) return this.keep(data, pos);
      this.checkedForId3 = true;
      pos += id3v2TagSize(data, pos);
      if (pos > data.length) {
        this.bytesToSkip = pos - data.length; // the tag continues in the next chunk
        this.leftover = new Uint8Array(0);
        return;
      }
    }

    // Parse loop: keep going while a whole header still fits.
    while (data.length - pos >= HEADER_SIZE) {
      const header = parseFrameHeader(data, pos);
      if (!header) {
        pos += 1; // not a frame: move forward one byte and look again
        continue;
      }

      if (!this.sawFirstFrame) {
        // Need enough of the first frame to look for a Xing/Info tag.
        const needed = Math.min(header.frameLength, header.xingOffset + 4);
        if (data.length - pos < needed) break; // wait for the next chunk
        this.sawFirstFrame = true;
        if (!hasXingTag(data, pos + header.xingOffset)) this.frameCount += 1;
      } else {
        this.frameCount += 1;
      }

      const frameEnd = pos + header.frameLength;
      if (frameEnd > data.length) {
        this.bytesToSkip = frameEnd - data.length; // the jump continues in the next chunk
        pos = data.length;
        break;
      }
      pos = frameEnd;
    }

    this.keep(data, pos);
  }

  /** Call once the stream has ended. Returns the number of audio frames found. */
  finish(): number {
    return this.frameCount;
  }

  /** Copy the unread tail so the rest of the chunk can be freed. */
  private keep(data: Uint8Array, pos: number): void {
    this.leftover = data.slice(pos);
  }
}

/** Counts frames in a whole buffer. Handy for tests and small inputs. */
export function countFrames(bytes: Uint8Array): number {
  const counter = new FrameCounter();
  counter.push(bytes);
  return counter.finish();
}

/**
 * Size of an ID3v2 tag at `pos` (header + body + optional footer), or 0 if there is none.
 * The size is "syncsafe": each of its 4 bytes uses only the low 7 bits, so that
 * the tag can never contain a false frame sync (0xFF).
 */
function id3v2TagSize(data: Uint8Array, pos: number): number {
  const isId3 = data[pos] === 0x49 && data[pos + 1] === 0x44 && data[pos + 2] === 0x33; // "ID3"
  if (!isId3) return 0;
  const flags = data[pos + 5]!;
  const bodySize =
    ((data[pos + 6]! & 0x7f) << 21) |
    ((data[pos + 7]! & 0x7f) << 14) |
    ((data[pos + 8]! & 0x7f) << 7) |
    (data[pos + 9]! & 0x7f);
  const footerSize = flags & 0x10 ? ID3V2_HEADER_SIZE : 0;
  return ID3V2_HEADER_SIZE + bodySize + footerSize;
}

/** A Xing/Info frame is an encoder summary with no audio, so it is not counted. */
function hasXingTag(data: Uint8Array, pos: number): boolean {
  const tag = String.fromCharCode(...data.subarray(pos, pos + 4));
  return tag === "Xing" || tag === "Info";
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

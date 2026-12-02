import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FrameCounter, countFrames } from "../src/mp3/frameCounter.js";

const sample = new Uint8Array(readFileSync(new URL("./fixtures/sample.mp3", import.meta.url)));

/** Mediainfo's count for the sample file. */
const SAMPLE_FRAME_COUNT = 6089;

function countInChunks(bytes: Uint8Array, chunkSize: number): number {
  const counter = new FrameCounter();
  for (let i = 0; i < bytes.length; i += chunkSize) {
    counter.push(bytes.subarray(i, i + chunkSize));
  }
  return counter.finish();
}

/** A silent-ish 104-byte frame: 32 kbps, 44.1 kHz, stereo, no padding. */
function frame(): Uint8Array {
  const f = new Uint8Array(104);
  f.set([0xff, 0xfb, 0x10, 0x00]);
  return f;
}

function bytesOf(...parts: (Uint8Array | number[])[]): Uint8Array {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let pos = 0;
  for (const a of arrays) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

describe("FrameCounter", () => {
  it("matches mediainfo on the sample file", () => {
    expect(countFrames(sample)).toBe(SAMPLE_FRAME_COUNT);
  });

  // Chunk boundaries land in different places for each size, including inside
  // the ID3 tag, inside headers and in the middle of frame jumps.
  it.each([1, 3, 7, 104, 1000, 4096, 65536])("gives the same count with %i-byte chunks", (size) => {
    expect(countInChunks(sample, size)).toBe(SAMPLE_FRAME_COUNT);
  });

  it("counts frames with no ID3 tag", () => {
    expect(countFrames(bytesOf(frame(), frame(), frame()))).toBe(3);
  });

  it("does not count a Xing/Info first frame", () => {
    const xing = frame();
    xing.set(
      [..."Info"].map((c) => c.charCodeAt(0)),
      36,
    );
    expect(countFrames(bytesOf(xing, frame(), frame()))).toBe(2);
  });

  it("only treats the first frame as a possible Xing frame", () => {
    const later = frame();
    later.set(
      [..."Xing"].map((c) => c.charCodeAt(0)),
      36,
    );
    expect(countFrames(bytesOf(frame(), later))).toBe(2);
  });

  it("skips a syncsafe ID3v2 tag whose size uses more than 7 bits", () => {
    // Size bytes 00 00 01 00 mean 128 (syncsafe), not 256.
    const tag = bytesOf([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 1, 0], new Uint8Array(128));
    expect(countFrames(bytesOf(tag, frame(), frame()))).toBe(2);
  });

  it("resyncs past junk bytes between frames", () => {
    expect(countFrames(bytesOf(frame(), [0x00, 0x12, 0xff], frame()))).toBe(2);
  });

  it("ignores a trailing ID3v1 tag", () => {
    const id3v1 = bytesOf([0x54, 0x41, 0x47], new Uint8Array(125)); // "TAG" + 125 bytes
    expect(countFrames(bytesOf(frame(), frame(), id3v1))).toBe(2);
  });

  it("returns 0 for data that is not an MP3", () => {
    expect(countFrames(new TextEncoder().encode("definitely not audio ".repeat(50)))).toBe(0);
  });

  it("returns 0 for empty input", () => {
    expect(countFrames(new Uint8Array(0))).toBe(0);
  });
});

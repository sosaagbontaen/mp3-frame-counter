import { describe, expect, it } from "vitest";
import { parseFrameHeader } from "../src/mp3/frameHeader.js";

const header = (...bytes: number[]) => Uint8Array.from(bytes);

describe("parseFrameHeader", () => {
  it("reads a 32 kbps, 44.1 kHz frame from the sample (104 bytes)", () => {
    const parsed = parseFrameHeader(header(0xff, 0xfb, 0x10, 0x64));
    expect(parsed).toMatchObject({
      bitrate: 32000,
      sampleRate: 44100,
      padding: 0,
      frameLength: 104,
    });
  });

  it("reads a 64 kbps frame (208 bytes, fraction dropped)", () => {
    expect(parseFrameHeader(header(0xff, 0xfb, 0x50, 0x00))?.frameLength).toBe(208);
  });

  it("adds one byte when the padding bit is set", () => {
    // 128 kbps, 44.1 kHz: 417 bytes, 418 with padding
    expect(parseFrameHeader(header(0xff, 0xfb, 0x90, 0x00))?.frameLength).toBe(417);
    expect(parseFrameHeader(header(0xff, 0xfb, 0x92, 0x00))?.frameLength).toBe(418);
  });

  it("reads a header at an offset", () => {
    expect(parseFrameHeader(header(0x00, 0xff, 0xfb, 0x10, 0x64), 1)?.frameLength).toBe(104);
  });

  it("puts the Xing offset at 36 for stereo and 21 for mono", () => {
    expect(parseFrameHeader(header(0xff, 0xfb, 0x10, 0x00))?.xingOffset).toBe(36);
    expect(parseFrameHeader(header(0xff, 0xfb, 0x10, 0xc0))?.xingOffset).toBe(21);
  });

  it.each([
    ["no sync", [0xfe, 0xfb, 0x10, 0x64]],
    ["MPEG-2, not MPEG-1", [0xff, 0xf3, 0x10, 0x64]],
    ["Layer II, not Layer III", [0xff, 0xfd, 0x10, 0x64]],
    ["free bitrate (0000)", [0xff, 0xfb, 0x00, 0x64]],
    ["bad bitrate (1111)", [0xff, 0xfb, 0xf0, 0x64]],
    ["reserved sample rate (11)", [0xff, 0xfb, 0x1c, 0x64]],
    ["ID3v1 tag text", [0x54, 0x41, 0x47, 0x20]],
  ])("rejects %s", (_name, bytes) => {
    expect(parseFrameHeader(header(...bytes))).toBeNull();
  });

  it("returns null when fewer than 4 bytes are left", () => {
    expect(parseFrameHeader(header(0xff, 0xfb, 0x10))).toBeNull();
  });
});

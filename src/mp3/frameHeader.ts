/**
 * Reads and validates a 4-byte MPEG-1 Layer III frame header.
 *
 * Header bits, numbered 1-32 from the left:
 *   1-11  sync (all 1s)          17-20 bitrate index
 *   12-13 version (11 = MPEG-1)   21-22 sample rate index
 *   14-15 layer (01 = Layer III)  23    padding
 *   16    protection (0 = CRC)    25-26 channel mode (11 = mono)
 */

export const HEADER_SIZE = 4;

/** Bitrate index -> kbps for MPEG-1 Layer III. 0 ("free") and 15 (bad) are not usable. */
const BITRATES_KBPS = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
] as const;

/** Sample rate index -> Hz for MPEG-1. Index 3 is reserved. */
const SAMPLE_RATES_HZ = [44100, 48000, 32000, 0] as const;

/** An MPEG-1 Layer III frame always holds 1152 samples: 1152 / 8 bits = 144. */
const SAMPLES_PER_FRAME_OVER_8 = 144;

export interface FrameHeader {
  readonly bitrate: number; // bits per second
  readonly sampleRate: number; // Hz
  readonly padding: 0 | 1; // one extra byte when set
  /** Total frame size in bytes, header included. */
  readonly frameLength: number;
  /** Where a Xing/Info tag would start, counted from the start of the frame. */
  readonly xingOffset: number;
}

/**
 * Returns the parsed header at `offset`, or `null` if those bytes are not a
 * valid MPEG-1 Layer III header. A `null` is normal while scanning, not an error.
 */
export function parseFrameHeader(bytes: Uint8Array, offset = 0): FrameHeader | null {
  if (bytes.length - offset < HEADER_SIZE) return null;

  const b0 = bytes[offset]!;
  const b1 = bytes[offset + 1]!;
  const b2 = bytes[offset + 2]!;
  const b3 = bytes[offset + 3]!;

  // Cheap filter first: bits 1-11 must all be 1.
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;

  const version = (b1 >> 3) & 0b11; // bits 12-13
  const layer = (b1 >> 1) & 0b11; // bits 14-15
  if (version !== 0b11 || layer !== 0b01) return null; // MPEG-1, Layer III only

  const bitrate = BITRATES_KBPS[b2 >> 4]! * 1000; // bits 17-20
  const sampleRate = SAMPLE_RATES_HZ[(b2 >> 2) & 0b11]!; // bits 21-22
  if (bitrate === 0 || sampleRate === 0) return null;

  const padding = ((b2 >> 1) & 1) as 0 | 1; // bit 23

  // Integer division: the fraction of a byte is dropped.
  const frameLength = Math.floor((SAMPLES_PER_FRAME_OVER_8 * bitrate) / sampleRate) + padding;

  // The Xing/Info tag sits after the header, the optional 2-byte CRC and the
  // "side info" block, which is 17 bytes for mono and 32 bytes otherwise.
  const hasCrc = (b1 & 1) === 0; // bit 16
  const isMono = b3 >> 6 === 0b11; // bits 25-26
  const xingOffset = HEADER_SIZE + (hasCrc ? 2 : 0) + (isMono ? 17 : 32);

  return { bitrate, sampleRate, padding, frameLength, xingOffset };
}

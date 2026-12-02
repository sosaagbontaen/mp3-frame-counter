"""Throwaway Python prototype of the Excalidraw design (written by Claude).

Checks the frame-counting logic before the real TypeScript version.
Reads the whole file into memory: fine for a prototype, not for the API.

Usage:
    python3 count_frames.py <file.mp3>              # follows the board as drawn
    python3 count_frames.py <file.mp3> --skip-xing  # adds the Xing/Info rule
"""

import sys

# Lookup tables from the MPEG-1 Layer III spec (index -> value).
BITRATES_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
SAMPLE_RATES_HZ = [44100, 48000, 32000, 0]


def skip_id3(data: bytes) -> int:
    """Skip ID3 header box: return where the audio starts."""
    if data[:3] != b"ID3":  # 49 44 33
        return 0
    # Last 4 bytes of the 10-byte header are the tag size S.
    # "Syncsafe": each byte only uses its low 7 bits, so shift by 7, not 8.
    size = (data[6] << 21) | (data[7] << 14) | (data[8] << 7) | data[9]
    return 10 + size  # jump 10 + S


def frame_length(header: bytes) -> int:
    """Validate the candidate and return its frame size, or 0 if not a frame."""
    b1, b2, b3 = header[1], header[2], header[3]
    if header[0] != 0xFF or (b1 & 0xE0) != 0xE0:  # sync: first 11 bits all 1
        return 0
    if (b1 >> 3) & 0b11 != 0b11:  # bits 12-13: 11 = MPEG-1
        return 0
    if (b1 >> 1) & 0b11 != 0b01:  # bits 14-15: 01 = Layer III
        return 0
    bitrate = BITRATES_KBPS[b2 >> 4] * 1000  # bits 17-20
    sample_rate = SAMPLE_RATES_HZ[(b2 >> 2) & 0b11]  # bits 21-22
    padding = (b2 >> 1) & 1  # bit 23
    if bitrate == 0 or sample_rate == 0:  # "free", bad or reserved values
        return 0
    return 144 * bitrate // sample_rate + padding  # // drops the fraction


def is_xing_frame(frame: bytes) -> bool:
    """Xing/Info summary frame: a valid header but no audio."""
    return b"Xing" in frame[:64] or b"Info" in frame[:64]


def count_frames(data: bytes, skip_xing: bool) -> int:
    pos = skip_id3(data)
    count = 0
    first = True
    while len(data) - pos >= 4:  # loop condition: a header still fits
        length = frame_length(data[pos : pos + 4])
        if length == 0:  # not valid: move forward 1 byte, check again
            pos += 1
            continue
        if not (first and skip_xing and is_xing_frame(data[pos : pos + length])):
            count += 1
        first = False
        pos += length  # jump forward by the frame size
    return count


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    with open(sys.argv[1], "rb") as f:
        data = f.read()
    print(count_frames(data, skip_xing="--skip-xing" in sys.argv))

# python3 count_frames.py ~/Downloads/"sample (2).mp3"
# python3 count_frames.py ~/Downloads/"sample (2).mp3" --skip-xing
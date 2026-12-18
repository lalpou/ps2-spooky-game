#!/usr/bin/env python3
"""
Encodes a mono 16-bit WAV into the PS2 ADPCM file that AthenaEnv's Sound.Sfx
loads: the format ps2sdk's adpenc writes, a 16-byte "APCM" header followed by
SPU-ADPCM blocks. A port of adpenc's encoder, for when the PS2 SDK isn't
installed.

Other formats can be turned into a suitable WAV first, e.g. on macOS:
  afconvert -f WAVE -d LEI16@48000 -c 1 input.mp3 input.wav

Usage: tools/make-adpcm.py <input.wav> <output.adp> [--start SECONDS] [--end SECONDS]
  --start and --end trim the sound, e.g. silence before an effect's onset.
"""
import argparse
import struct
import wave

# Prediction filters of the SPU's ADPCM decoder.
FILTERS = [(0.0, 0.0), (-60 / 64, 0.0), (-115 / 64, 52 / 64), (-98 / 64, 55 / 64), (-122 / 64, 60 / 64)]
BLOCK = 28
FLAG_LAST_BLOCKS = 1
FLAG_END = 7


class Encoder:
    """adpenc keeps the filter history between blocks in statics; this keeps it here."""

    def __init__(self):
        self.predict_s1 = self.predict_s2 = 0.0
        self.pack_s1 = self.pack_s2 = 0.0

    def find_predict(self, block):
        """Picks the filter whose output peaks lowest, and the shift that fits that peak in 4 bits."""
        best, best_peak = 0, 1e10
        outputs = []
        s1 = s2 = 0.0
        for i, (f0, f1) in enumerate(FILTERS):
            s1, s2 = self.predict_s1, self.predict_s2
            out, peak = [], 0.0
            for sample in block:
                s0 = min(30719.0, max(-30720.0, float(sample)))
                ds = s0 + s1 * f0 + s2 * f1
                out.append(ds)
                peak = max(peak, abs(ds))
                s2, s1 = s1, s0
            outputs.append(out)
            if peak < best_peak:
                best, best_peak = i, peak
            # Near silence: adpenc stops searching and uses no prediction.
            if best_peak <= 7:
                best = 0
                break
        self.predict_s1, self.predict_s2 = s1, s2

        whole = int(best_peak)
        shift, mask = 0, 0x4000
        while shift < 12 and not mask & (whole + (mask >> 3)):
            shift += 1
            mask >>= 1
        return best, shift, outputs[best]

    def pack(self, filtered, predict, shift):
        f0, f1 = FILTERS[predict]
        nibbles = []
        for value in filtered:
            s0 = value + self.pack_s1 * f0 + self.pack_s2 * f1
            di = (int(s0 * (1 << shift)) + 0x800) & ~0xFFF
            di = max(-32768, min(32767, di))
            nibbles.append(di)
            self.pack_s2 = self.pack_s1
            self.pack_s1 = float(di >> shift) - s0
        return nibbles


def encode(samples):
    encoder = Encoder()
    out = bytearray()
    remaining = len(samples)
    padded = samples + [0] * (-len(samples) % BLOCK)
    flags = predict = shift = 0
    for start in range(0, len(padded), BLOCK):
        predict, shift, filtered = encoder.find_predict(padded[start : start + BLOCK])
        nibbles = encoder.pack(filtered, predict, shift)
        out += bytes([(predict << 4) | shift, flags])
        for k in range(0, BLOCK, 2):
            out.append(((nibbles[k + 1] >> 8) & 0xF0) | ((nibbles[k] >> 12) & 0x0F))
        remaining -= BLOCK
        if remaining < BLOCK:
            flags = FLAG_LAST_BLOCKS
    out += bytes([(predict << 4) | shift, FLAG_END]) + bytes(14)
    return bytes(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("input")
    parser.add_argument("output")
    parser.add_argument("--start", type=float, default=0.0)
    parser.add_argument("--end", type=float, default=None)
    args = parser.parse_args()

    with wave.open(args.input) as wav:
        if wav.getnchannels() != 1 or wav.getsampwidth() != 2:
            raise SystemExit("input must be a mono 16-bit WAV")
        rate = wav.getframerate()
        frames = wav.getnframes()
        samples = list(struct.unpack(f"<{frames}h", wav.readframes(frames)))
    end = len(samples) if args.end is None else int(args.end * rate)
    samples = samples[int(args.start * rate) : end]

    # version 1, mono, no loop, reserved; pitch is relative to the SPU's 48 kHz.
    header = b"APCM" + struct.pack("<BBBBII", 1, 1, 0, 0, rate * 4096 // 48000, len(samples))
    with open(args.output, "wb") as out:
        out.write(header + encode(samples))
    print(f"{args.output}: {len(samples)} samples at {rate} Hz, {len(samples) / rate:.2f}s")


if __name__ == "__main__":
    main()

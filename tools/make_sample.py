"""Makes public/sample.wav, the synthetic voice behind "Play a recorded run".

Usage: python make_sample.py <folder of the kokoro-en-v0_19 sherpa-onnx model>
Needs sherpa-onnx and numpy. Output: 16 kHz, 16-bit, mono.
"""
import os
import sys
import wave

import numpy as np
import sherpa_onnx

LINES = [
    "T P one, five point zero two volts.",
    "T P two, four point one eight volts.",
    "T P three, one point one two volts.",
    "T P four, one point zero five volts.",
    "T P five, zero point five six volts.",
    "T P six, four point seven kilohms.",
]
RATE, GAP = 16000, 1.9

m = sys.argv[1]
tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
    kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
        model=os.path.join(m, "model.onnx"), voices=os.path.join(m, "voices.bin"),
        tokens=os.path.join(m, "tokens.txt"), data_dir=os.path.join(m, "espeak-ng-data"), lang="en-us"),
    num_threads=4)))

parts = [np.zeros(int(0.4 * RATE), np.float32)]
for line in LINES:
    a = tts.generate(line, sid=6, speed=1.0)
    x = np.asarray(a.samples, np.float32)
    loud = np.flatnonzero(np.abs(x) > 0.01)
    x = x[loud[0]:loud[-1] + 1]
    # Average before dropping samples, so the 24 to 16 kHz step does not alias.
    x = np.convolve(x, np.hanning(5) / np.hanning(5).sum(), "same")
    n = int(len(x) * RATE / a.sample_rate)
    parts += [np.interp(np.arange(n) * a.sample_rate / RATE, np.arange(len(x)), x).astype(np.float32),
              np.zeros(int(GAP * RATE), np.float32)]
y = np.concatenate(parts)
y *= 0.8 / np.abs(y).max()
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "sample.wav")
with wave.open(out, "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(RATE)
    w.writeframes((y * 32767).astype("<i2").tobytes())
print(f"{len(y) / RATE:.1f} s")

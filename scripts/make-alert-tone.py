"""A signature vehicle alarm, synthesised from scratch (no licensing).

Run: python3 scripts/make-alert-tone.py out.wav -- then copy the file to
public/sounds/alert.wav, android/app/src/main/res/raw/vehicle_alert.wav,
ios/App/App/vehicle_alert.wav and
android-native/app/src/main/res/raw/vehicle_alert.wav (all the same tone).
Changing the tone again means a new Android channel id in both apps -- a
channel's sound is fixed once created.

Shape, 2.5 s:
  1. Two rising "whoop" sweeps, 650 -> 1700 Hz, square-ish timbre (odd
     harmonics) so they cut through traffic noise on a phone speaker.
  2. A three-note ascending bell motif, C6 E6 G6 -- the memorable part:
     nobody else's phone makes it.
  3. A short bright two-note chord with a fast tremolo, to end on urgency.
Peak-normalised close to full scale with a soft limiter, 44.1 kHz mono 16-bit.
"""
import math, struct, sys, wave

RATE = 44100
out = []

def add(samples, at):
    start = int(at * RATE)
    if len(out) < start + len(samples):
        out.extend([0.0] * (start + len(samples) - len(out)))
    for i, v in enumerate(samples):
        out[start + i] += v

def env(i, n, attack=0.008, release=0.04):
    t = i / RATE; d = n / RATE
    a = min(1.0, t / attack) if attack else 1.0
    r = min(1.0, (d - t) / release) if release else 1.0
    return max(0.0, min(a, r))

def whoop(dur, f0, f1):
    n = int(dur * RATE); phase = 0.0; s = []
    for i in range(n):
        x = i / n
        f = f0 * (f1 / f0) ** (x ** 0.8)          # exponential rise
        phase += 2 * math.pi * f / RATE
        v = math.sin(phase) + 0.33 * math.sin(3 * phase) + 0.18 * math.sin(5 * phase)
        s.append(0.55 * v * env(i, n, 0.01, 0.05))
    return s

def bell(dur, f):
    n = int(dur * RATE); s = []
    for i in range(n):
        t = i / RATE
        decay = math.exp(-t * 3.2)
        v = (math.sin(2 * math.pi * f * t)
             + 0.45 * math.sin(2 * math.pi * 2 * f * t) * math.exp(-t * 10)
             + 0.25 * math.sin(2 * math.pi * 3.01 * f * t) * math.exp(-t * 14))
        s.append(0.7 * v * decay * env(i, n, 0.004, 0.03))
    return s

def chord(dur, freqs, trem_hz=14):
    n = int(dur * RATE); s = []
    for i in range(n):
        t = i / RATE
        trem = 0.65 + 0.35 * math.sin(2 * math.pi * trem_hz * t)
        v = sum(math.sin(2 * math.pi * f * t) + 0.3 * math.sin(2 * math.pi * 2 * f * t) for f in freqs) / len(freqs)
        s.append(0.75 * v * trem * env(i, n, 0.01, 0.12))
    return s

add(whoop(0.38, 650, 1700), 0.00)
add(whoop(0.38, 650, 1700), 0.42)
for k, f in enumerate([1046.5, 1318.5, 1568.0]):   # C6 E6 G6
    add(bell(0.42, f), 0.92 + k * 0.19)
add(chord(0.85, [1568.0, 1975.5]), 1.62)           # G6 + B6

peak = max(abs(v) for v in out)
gain = 3.2 / peak                                   # drive into the limiter
data = [math.tanh(v * gain) / math.tanh(3.2) * 0.97 for v in out]

with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
    w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, v)) * 32767)) for v in data))
print(f"{len(data)/RATE:.2f}s, {len(data)*2/1024:.0f} KiB")

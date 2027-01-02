# Makes the sounds of the flares: our own, for this game.
# python tools/flare.py <out folder>. Needs numpy, scipy, soundfile and ffmpeg.
#   flare.mp3: what the pilot hears in the cockpit. A tiny high blip, and then a low, steady and almost pure tone: from high to low, which feels like a relief.
#     Dry, with no echo, no whoosh and no click of a switch ("a mechanical keyboard"), by the user's order.
#   flare-out-*.mp3 and flare-in-*.mp3: one flare kicked out of its tube, from outside and through the jet from the seat. The game plays one for each flare that leaves.
#     Their shape follows what was measured in a film clip of the user's (a hollow knock near 200 and 500 Hz, about 25 ms, a thud under it and a snap on top).
#     Nothing of that clip is in them.
# The tones and the low end are plain maths. The thud in tools/flare is what earshot (https://github.com/Leonxlnx/earshot) works out from
# public domain recordings (thump/door), free to use.
import subprocess
import sys
from pathlib import Path
import numpy as np
import soundfile
from scipy.signal import butter, sosfilt

R = 44100
HERE = Path(__file__).with_suffix('')
OUT = sys.argv[1]
rng = np.random.default_rng(5)


def band(x, kind, hz, order=2):
    return sosfilt(butter(order, hz, kind, fs=R, output='sos'), x)


def one(x):
    return x / np.abs(x).max()


def time(long):
    return np.arange(int(long * R)) / R


def part(name, pitch=0.0):
    """A piece of something real, out of `tools/flare`. `pitch` is in semitones, as on a tape: lower is also slower and bigger."""
    x, rate = soundfile.read(f'{HERE}/{name}.flac', always_2d=True)
    x = x[:, 0]
    return one(np.interp(np.arange(0, len(x) - 1, rate / R * 2 ** (pitch / 12)), np.arange(len(x)), x))


def tone(pitch, long, overtones, start=0.0):
    """Dead steady, with hard edges. `start`: how much louder its first 20 ms are, which gives it its knock."""
    s = time(long)
    wave = np.sin(2 * np.pi * pitch * s) + sum(np.sin(2 * np.pi * pitch * k * s) * 10 ** (db / 20) for k, db in overtones)
    return wave * np.minimum(1, s / 0.0015) * np.clip((long - s) / 0.005, 0, 1) * (1 + start * np.exp(-s / 0.014))


def stroke(inside):
    """Never twice the same: each tube rings a little differently."""
    s = time(0.26 if inside else 0.2)
    tune = rng.uniform(0.95, 1.06)
    hit = np.minimum(1, s / 0.0006)

    def ring(hz, fall, slide=0.0):
        return np.sin(2 * np.pi * tune * (hz * s + slide * (1 - np.exp(-s / 0.008)))) * np.exp(-s / fall) * hit

    z = rng.standard_normal(len(s))
    thud = part('thump-door', rng.uniform(1, 3) - (5 if inside else 0))[: len(s)]
    thud = np.pad(thud * np.exp(-np.arange(len(thud)) / R / 0.04), (0, len(s) - len(thud)))
    if inside:
        # Through the floor and the seat: the blow itself, hardly any air, and the panels answering.
        out = 1.0 * ring(64, 0.045, 1.3) + 0.75 * ring(128, 0.03, 0.8) + 0.5 * ring(205, 0.022) + 0.16 * ring(510, 0.012) + 0.8 * thud
        out += 0.10 * one(band(z, 'bandpass', [900, 2400])) * np.exp(-s / 0.012)
        out = band(np.tanh(1.5 * out), 'lowpass', 1500)
    else:
        out = 0.9 * ring(66, 0.03, 1.5) + 1.0 * ring(208, 0.016, 0.9) + 0.6 * ring(505, 0.010, 1.0) + 0.6 * thud
        out += 0.9 * one(band(z, 'bandpass', [700, 2600])) * np.exp(-s / 0.01) + 1.0 * one(band(z, 'highpass', 3000)) * np.exp(-s / 0.005)
        # A breath of open air after it.
        out += 0.05 * one(band(z, 'bandpass', [400, 3000])) * np.exp(-s / 0.045)
        out = np.tanh(1.7 * out)
    out[-400:] *= np.linspace(1, 0, 400)
    return one(out) * 0.85


def save(name, x):
    data = (x * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(R), '-ac', '1', '-i', '-', '-b:a', '128k', f'{OUT}/{name}.mp3'], input=data, check=True)


beep = np.zeros(int(0.34 * R))
for sound, at, loud in ((tone(2230, 0.055, ((2, -15), (3, -8))), 0, 0.14), (tone(518, 0.205, ((3, -25), (5, -25), (7, -28), (9, -34), (11, -35)), 0.28), 0.075, 0.56)):
    i = int(at * R)
    beep[i:i + len(sound)] += sound * loud
save('flare', beep)
for i in range(4):
    save(f'flare-out-{i + 1}', stroke(False))
    save(f'flare-in-{i + 1}', stroke(True))

# Makes missile.mp3, a missile leaving the rail, from the physics of it. Nothing recorded is in it, so nobody's licence is needed.
# python tools/missile.py <out.mp3>. Needs numpy, scipy and ffmpeg on the PATH.
import subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt

R, SECONDS, C = 48000, 3.2, 340.0
PUSH = 250.0  # How fast the missile pulls away from the jet, m/s2: 25 g.
rng = np.random.default_rng(11)
n = int(SECONDS * R)
t = np.arange(n) / R


def band(x, low, high, order=2):
    return sosfilt(butter(order, [low, high], 'bandpass', fs=R, output='sos'), x)


def low(x, hz, order=2):
    return sosfilt(butter(order, hz, 'lowpass', fs=R, output='sos'), x)


def unit(x):
    return x / x.std()


def shocks(x, steep):
    """Loud parts of a wave travel faster than quiet ones and pile up into shocks: that is the crackle of a rocket."""
    arrives = np.maximum.accumulate(np.arange(len(x)) - steep * R * x)
    return np.interp(np.arange(len(x)), arrives, x)


def level(x):
    """Each octave as strong as it should be next to a motor: full below, open above, and never a hiss."""
    octaves = 31.25 * 2 ** np.arange(10)
    want = np.array([-26, -14, -9, -6, -3, 0, 0, -1, -4, -9.0])
    f = np.fft.rfftfreq(len(x), 1 / R)
    spectrum = np.fft.rfft(x)
    power = abs(spectrum) ** 2
    have = np.array([10 * np.log10(power[(f > o / 1.41) & (f < o * 1.41)].sum()) for o in octaves])
    gain = np.interp(np.log(np.maximum(f, 20)), np.log(octaves), want - have)
    return unit(np.fft.irfft(spectrum * 10 ** (gain / 20), len(x)))


def exhaust():
    """The steady noise of the motor, one ear's worth."""
    slow = unit(low(rng.standard_normal(n), 14))
    body = unit(band(rng.standard_normal(n), 70, 420)) + 0.75 * unit(band(rng.standard_normal(n), 300, 1500))
    # Gusts: a flame is never even.
    body = unit(body) * (1 + 0.18 * np.clip(slow, -2, 2))
    return level(unit(shocks(unit(body), 0.00034)) + 0.1 * unit(band(rng.standard_normal(n), 2500, 12000)))


# When the sound that is heard now left the missile, and how far away it was then.
left = np.linspace(0, SECONDS, n)
far = 0.5 * PUSH * left ** 2
then = np.interp(t, left + far / C, left)
far = 0.5 * PUSH * then ** 2
near = 1 / (1 + far / 30) ** 0.85


def leaving(x):
    """Heard from the jet: the pitch falls, and the distance takes the treble first."""
    x = np.interp(then * R, np.arange(n), x)
    bright, mid, dull = x, low(x, 3800), low(x, 1100)
    a, b = np.clip(far / 240, 0, 1), np.clip((far - 150) / 700, 0, 1)
    return ((bright * (1 - a) + mid * a) * (1 - b) + dull * b) * near


lit = np.clip((t - 0.018) / 0.07, 0, 1) ** 1.6  # The flame stands within a tenth of a second.
both = exhaust()
roar = np.stack([leaving(0.72 * both + 0.69 * exhaust()) * lit for _ in range(2)], 1)

# The ignition: one pressure wave, a hard bark, and a blow that is felt more than heard.
wave = np.where(t < 0.007, 1 - 2 * t / 0.007, 0)
bark = unit(shocks(unit(band(rng.standard_normal(n), 160, 2600)), 0.0005)) * np.exp(-t / 0.028)
blow = np.sin(2 * np.pi * (41 * t + 3.4 * (1 - np.exp(-t / 0.035)))) * np.exp(-t / 0.17) * np.minimum(1, t / 0.0015)
kick = (0.8 * wave + 0.42 * bark + 0.95 * blow)[:, None]

# The land and the clouds throw it back, long after and low.
m = int(1.6 * R)
late = np.stack([low(rng.standard_normal(m), 900) for _ in range(2)], 1) * (np.exp(-np.arange(m) / R / 0.42) * np.minimum(1, np.arange(m) / R / 0.09))[:, None]
late /= np.sqrt((late ** 2).sum(0))
dry = kick + 0.34 * roar
size = n + m
echo = np.fft.irfft(np.fft.rfft(dry, size, axis=0) * np.fft.rfft(late, size, axis=0), size, axis=0)[:n]

y = dry + 0.22 * echo
y = sosfilt(butter(2, 26, 'highpass', fs=R, output='sos'), y, axis=0)
y = np.tanh(1.1 * y)
y *= np.clip((SECONDS - t) / 0.7, 0, 1)[:, None] ** 1.5
y *= 0.48 / abs(y).max()  # Any louder, and the game's last stage flattens the kick.
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '2', '-i', '-', '-ar', '44100', '-b:a', '192k', sys.argv[1]], input=y.astype('<f4').tobytes(), check=True)

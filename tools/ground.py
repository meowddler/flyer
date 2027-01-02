"""Pack a photo of the ground and its relief into one picture: red and green are the way the surface leans, blue is how bright it is, 128 being the mean.
The colours of the land come from the game, so one picture serves for grey, red and snowy rock alike. Needs numpy and ffmpeg.

    python tools/ground.py <photo.jpg> <normals.jpg> <out.jpg>
"""
import subprocess
import sys
import numpy as np

SIZE = 1024


def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'scale={SIZE}:{SIZE}', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(SIZE, SIZE, 3).astype(np.float64)


photo, normals, out = sys.argv[1:4]
light = read(photo) @ np.array([0.3, 0.59, 0.11])
# Broad light and dark patches would show where the picture repeats. Blurred all round its edges, so that it still joins up.
k = np.fft.fftfreq(SIZE) * SIZE
broad = np.fft.ifft2(np.fft.fft2(light) * np.exp(-(k[:, None] ** 2 + k[None, :] ** 2) / (2 * 3.0 ** 2))).real
bright = light / np.maximum(broad, 1)
bright *= 128 / bright.mean()
lean = read(normals)[..., :2]
lean += 128 - lean.mean(axis=(0, 1))
packed = np.dstack([lean, bright]).clip(0, 255).astype(np.uint8)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{SIZE}x{SIZE}', '-i', '-', '-pix_fmt', 'yuvj444p', '-q:v', '4', out], input=packed.tobytes(), check=True)
print(out, packed.mean(axis=(0, 1)).round(1), packed.std(axis=(0, 1)).round(1))

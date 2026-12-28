"""Makes test photos in the folder given. Upright, each has red top left, green top right, blue below."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

out = Path(sys.argv[1])
T = Image.Transpose
STORED = {1: None, 2: T.FLIP_LEFT_RIGHT, 3: T.ROTATE_180, 4: T.FLIP_TOP_BOTTOM,
          5: T.TRANSPOSE, 6: T.ROTATE_90, 7: T.TRANSVERSE, 8: T.ROTATE_270}

def picture(w, h):
    a = np.zeros((h, w, 3), np.uint8)
    a[: h // 2, : w // 2] = (220, 30, 30)
    a[: h // 2, w // 2 :] = (30, 200, 30)
    a[h // 2 :] = (30, 30, 220)
    return Image.fromarray(a)

def exif(orientation, taken="2018:01:08 18:44:38"):
    e = Image.Exif()
    e[0x0112] = orientation
    e[0x8769] = {0x9003: taken}
    return e.tobytes()

(out / "orient").mkdir(parents=True)
(out / "raw").mkdir()
for o, t in STORED.items():
    im = picture(1200, 800)
    if t is not None:
        im = im.transpose(t)
    im.save(out / "orient" / f"{o}.jpg", exif=exif(o))
    im.save(out / "raw" / f"{o}.jpg")

show = out / "show" / "Počitnice š ž 🌞"
show.mkdir(parents=True)
y, x = np.mgrid[0:4000, 0:6000]
noise = np.random.default_rng(1).integers(0, 40, (4000, 6000, 1))
big = np.concatenate([(x // 30 % 215)[..., None], (y // 20 % 215)[..., None], ((x + y) // 50 % 215)[..., None]], 2) + noise
Image.fromarray(big.astype(np.uint8)).save(show / "24 megapixels.jpg", quality=90, exif=exif(1))
picture(800, 1200).save(show / "portrait & 100%.jpg", exif=exif(1, "0000:00:00 00:00:00"))
picture(1920, 1080).save(show / "full.png")
picture(640, 480).save(show / "small.webp")
picture(640, 480).save(show / "old.bmp")
picture(640, 480).save(show / "first.gif")
(show / "damaged.jpg").write_bytes((show / "portrait & 100%.jpg").read_bytes()[:300])
(show / "text.jpg").write_bytes(b"not a photo")
(show / "empty.jpg").write_bytes(b"")
(show / "@eaDir").mkdir()
(show / "@eaDir" / "thumb.jpg").write_bytes(b"x")

#!/usr/bin/env python3
"""Regenerate Shenook's original, offline demo covers and ambient audio.

Requires Python 3 and FFmpeg/ffprobe on PATH. All artwork and samples are
procedurally synthesized here; nothing is fetched from the network.
"""

from __future__ import annotations

import array
import hashlib
import io
import json
import math
from pathlib import Path
import random
import shutil
import struct
import subprocess
import wave
import zlib


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "assets" / "demo"
RATE = 22_050
CLIPS = (
    ("quiet-beginning", 30, 1103),
    ("slow-breath", 24, 2701),
    ("city-after-rain", 32, 3407),
    ("evening-platform", 26, 4513),
    ("garden-notes", 28, 5701),
    ("morning-canopy", 22, 6917),
)


class Illustration:
    """Small RGB drawing surface, supersampled for smooth geometric edges."""

    def __init__(self, background: tuple[int, int, int], size: int = 512):
        self.size = size
        self.scale = 2
        self.width = size * self.scale
        self.pixels = bytearray(background * (self.width * self.width))

    def span(self, y: int, left: int, right: int, color: tuple[int, int, int]):
        if not 0 <= y < self.width:
            return
        left, right = max(0, left), min(self.width, right)
        if right > left:
            start = 3 * (y * self.width + left)
            self.pixels[start:start + 3 * (right - left)] = bytes(color) * (right - left)

    def rect(self, x: float, y: float, width: float, height: float, color: tuple[int, int, int]):
        for row in range(round(y * self.scale), round((y + height) * self.scale)):
            self.span(row, round(x * self.scale), round((x + width) * self.scale), color)

    def circle(self, x: float, y: float, radius: float, color: tuple[int, int, int]):
        cx, cy, r = x * self.scale, y * self.scale, radius * self.scale
        for row in range(max(0, math.floor(cy - r)), min(self.width, math.ceil(cy + r))):
            dy = row + 0.5 - cy
            half = math.sqrt(max(0, r * r - dy * dy))
            self.span(row, math.ceil(cx - half - 0.5), math.floor(cx + half - 0.5) + 1, color)

    def polygon(self, points: tuple[tuple[float, float], ...], color: tuple[int, int, int]):
        points = tuple((x * self.scale, y * self.scale) for x, y in points)
        for row in range(max(0, math.floor(min(y for _, y in points))),
                         min(self.width, math.ceil(max(y for _, y in points)))):
            intersections = []
            y = row + 0.5
            for i, (x1, y1) in enumerate(points):
                x2, y2 = points[(i + 1) % len(points)]
                if (y1 <= y < y2) or (y2 <= y < y1):
                    intersections.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
            intersections.sort()
            for i in range(0, len(intersections) - 1, 2):
                self.span(row, math.ceil(intersections[i] - 0.5), math.ceil(intersections[i + 1] - 0.5), color)

    def line(self, x1: float, y1: float, x2: float, y2: float, thickness: float,
             color: tuple[int, int, int]):
        length = math.hypot(x2 - x1, y2 - y1)
        if length == 0:
            return
        dx, dy = (y2 - y1) * thickness / (2 * length), (x1 - x2) * thickness / (2 * length)
        self.polygon(((x1 + dx, y1 + dy), (x2 + dx, y2 + dy),
                      (x2 - dx, y2 - dy), (x1 - dx, y1 - dy)), color)

    def save(self, path: Path):
        rows = []
        for y in range(self.size):
            row = bytearray([0])  # PNG filter type: none.
            for x in range(self.size):
                top = 3 * ((y * 2) * self.width + x * 2)
                lower = top + self.width * 3
                for channel in range(3):
                    row.append((self.pixels[top + channel] + self.pixels[top + 3 + channel]
                                + self.pixels[lower + channel] + self.pixels[lower + 3 + channel]) // 4)
            rows.append(row)

        def chunk(kind: bytes, payload: bytes):
            return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))

        path.write_bytes(b"\x89PNG\r\n\x1a\n"
                         + chunk(b"IHDR", struct.pack(">IIBBBBB", self.size, self.size, 8, 2, 0, 0, 0))
                         + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


def covers():
    dawn = Illustration((249, 231, 211))
    dawn.circle(356, 150, 76, (238, 137, 107))
    dawn.rect(0, 251, 512, 261, (222, 231, 218))
    dawn.polygon(((0, 288), (106, 182), (235, 326), (368, 236), (512, 312), (512, 512), (0, 512)), (134, 174, 163))
    dawn.polygon(((0, 383), (162, 286), (282, 388), (421, 315), (512, 366), (512, 512), (0, 512)), (62, 117, 115))
    dawn.polygon(((162, 512), (230, 412), (288, 365), (268, 419), (248, 512)), (244, 220, 184))
    dawn.line(54, 96, 99, 96, 3, (209, 175, 151))
    dawn.line(76, 85, 76, 108, 3, (209, 175, 151))
    dawn.save(OUTPUT / "quiet-beginning.png")

    city = Illustration((29, 59, 74))
    city.circle(382, 110, 49, (240, 188, 135))
    city.rect(0, 343, 512, 169, (29, 78, 86))
    buildings = ((0, 176, 75), (65, 228, 87), (145, 135, 80), (220, 210, 72), (283, 165, 98), (372, 249, 74), (440, 200, 72))
    for index, (x, y, width) in enumerate(buildings):
        city.rect(x, y, width, 355 - y, (44 + index * 2, 83 + index, 93 + index))
        for window_y in range(y + 20, 330, 34):
            for window_x in range(x + 15, min(505, x + width - 8), 25):
                if (window_y // 10 + window_x // 10) % 3 != 0:
                    city.rect(window_x, window_y, 7, 12, (226, 164, 119))
    for x, y, length in ((25, 385, 92), (145, 433, 118), (318, 380, 107), (365, 469, 104), (62, 482, 109)):
        city.line(x, y, x + length, y, 5, (91, 146, 143))
        city.line(x + 21, y + 9, x + length - 16, y + 9, 3, (203, 161, 129))
    rain = random.Random(701)
    for _ in range(37):
        x, y = rain.randrange(12, 510), rain.randrange(14, 332)
        city.line(x, y, x - 5, y + 15, 1.2, (99, 139, 145))
    city.save(OUTPUT / "city-after-rain.png")

    garden = Illustration((233, 234, 211))
    garden.circle(382, 122, 72, (244, 195, 126))
    garden.rect(0, 414, 512, 98, (128, 161, 124))
    for x, top, lean, stem, leaf in ((74, 125, 28, (55, 104, 83), (91, 139, 100)),
                                    (240, 87, -18, (49, 96, 82), (66, 121, 101)),
                                    (406, 218, -38, (66, 115, 85), (143, 172, 111))):
        garden.line(x, 512, x + lean, top, 7, stem)
        for index in range(5):
            y = top + 35 + index * 58
            center = x + lean * (512 - y) / (512 - top)
            side = -1 if index % 2 else 1
            garden.polygon(((center, y + 25), (center + side * 60, y - 18),
                            (center + side * 75, y - 61), (center + side * 20, y - 40)), leaf)
    garden.circle(154, 371, 22, (220, 133, 102))
    garden.circle(341, 421, 18, (239, 171, 121))
    garden.save(OUTPUT / "garden-notes.png")


def chirps(seed: int, duration: int, count: int, lowest: int, highest: int):
    randomizer = random.Random(seed)
    calls = []
    for _ in range(count):
        start = randomizer.uniform(1.4, duration - 1.8)
        length = randomizer.uniform(0.17, 0.48)
        frequency = randomizer.uniform(lowest, highest)
        slope = randomizer.uniform(250, 900) * (-1 if randomizer.random() < 0.3 else 1)
        calls.append((start, length, frequency, slope, randomizer.uniform(0.012, 0.028)))
    return calls


def synthesize(name: str, duration: int, seed: int) -> bytes:
    rng = random.Random(seed)
    calls = chirps(seed + 91, duration, 16 if name == "morning-canopy" else 10, 1250, 2800)
    droplets = chirps(seed + 301, duration, 28, 700, 2000)
    samples = array.array("f")
    low = soft = 0.0
    tau = 2 * math.pi

    for frame in range(duration * RATE):
        t = frame / RATE
        white = rng.uniform(-1, 1)
        low = 0.997 * low + 0.003 * white
        soft = 0.80 * soft + 0.20 * white
        if name == "quiet-beginning":
            value = (0.045 * math.sin(tau * 146.8324 * t) + 0.025 * math.sin(tau * 220 * t)
                     + 0.018 * math.sin(tau * 293.6648 * t)) * (0.73 + 0.22 * math.sin(tau * 0.055 * t))
            value += 0.16 * low + 0.003 * soft
        elif name == "slow-breath":
            breath = (0.5 - 0.5 * math.cos(tau * t / 8)) ** 1.5
            value = (0.020 + 0.14 * breath) * soft + 0.12 * low
            value += 0.026 * math.sin(tau * 130.8128 * t) + 0.014 * math.sin(tau * 196 * t)
        elif name == "city-after-rain":
            value = 0.16 * soft + 0.28 * low
            value += 0.012 * math.sin(tau * 55 * t) * (0.6 + 0.4 * math.sin(tau * 0.04 * t))
            for start, length, frequency, _, gain in droplets:
                delta = t - start
                if 0 <= delta < length:
                    value += gain * math.sin(tau * frequency * delta) * math.exp(-22 * delta)
        elif name == "evening-platform":
            passing = math.exp(-((t - duration * 0.55) / 4.6) ** 2)
            value = 0.018 * math.sin(tau * 65.4064 * t) + 0.018 * math.sin(tau * 98 * t)
            value += (0.020 + 0.075 * passing) * soft + 0.18 * low
            value += 0.012 * passing * math.sin(tau * (43 * t + 0.04 * t * t))
        else:
            wind = 0.5 + 0.5 * math.sin(tau * 0.065 * t)
            value = (0.025 + 0.025 * wind) * soft + 0.28 * low
            if name == "garden-notes":
                value += 0.022 * math.sin(tau * 174.6141 * t) + 0.015 * math.sin(tau * 261.6256 * t)
            for start, length, frequency, slope, gain in calls:
                delta = t - start
                if 0 <= delta < length:
                    envelope = math.sin(math.pi * delta / length) ** 2
                    value += gain * envelope * math.sin(tau * (frequency * delta + 0.5 * slope * delta * delta))
        fade = min(1.0, t / 1.8, (duration - t) / 2.4)
        samples.append(value * fade)

    # A conservative common peak keeps all six short clips comfortable. No
    # compression/limiting changes the intentional dynamics of the textures.
    peak = max(abs(sample) for sample in samples)
    gain = min(3.0, 0.45 / max(peak, 0.001))
    pcm = array.array("h", (round(max(-1, min(1, sample * gain)) * 32767) for sample in samples))
    if struct.pack("=H", 1) != struct.pack("<H", 1):
        pcm.byteswap()
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(RATE)
        output.writeframes(pcm.tobytes())
    return buffer.getvalue()


def tool(name: str) -> str:
    result = shutil.which(name)
    if not result:
        raise SystemExit(f"{name} is required on PATH.")
    return result


def main():
    ffmpeg, ffprobe = tool("ffmpeg"), tool("ffprobe")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    covers()
    # Remove only the three empty WAV placeholders from the initial demo setup.
    for name in ("quiet-beginning", "city-after-rain", "garden-notes"):
        placeholder = OUTPUT / f"{name}.wav"
        if placeholder.is_file() and placeholder.stat().st_size == 46:
            placeholder.unlink()

    manifest = []
    for name, duration, seed in CLIPS:
        destination = OUTPUT / f"{name}.mp3"
        source = synthesize(name, duration, seed)
        subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                        "-i", "pipe:0", "-map_metadata", "-1", "-fflags", "+bitexact",
                        "-flags:a", "+bitexact", "-c:a", "libmp3lame", "-b:a", "64k",
                        "-ar", str(RATE), "-ac", "1", "-id3v2_version", "3", str(destination)],
                       input=source, check=True)
        information = json.loads(subprocess.check_output(
            [ffprobe, "-v", "error", "-select_streams", "a:0", "-show_entries",
             "stream=codec_name,sample_rate,channels:format=duration,size", "-of", "json", str(destination)], text=True))
        stream, container = information["streams"][0], information["format"]
        actual = float(container["duration"])
        if stream["codec_name"] != "mp3" or stream["channels"] != 1 or abs(actual - duration) > 0.15 or destination.stat().st_size < 1000:
            raise RuntimeError(f"Unexpected media output for {name}: {information}")
        subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin",
                        "-i", str(destination), "-f", "null", "-"], check=True)
        manifest.append({"file": destination.name, "intendedDurationSeconds": duration,
                         "containerDurationSeconds": round(actual, 6), "bytes": destination.stat().st_size,
                         "sha256": hashlib.sha256(destination.read_bytes()).hexdigest()})
    total = sum(path.stat().st_size for path in OUTPUT.iterdir() if path.suffix in (".mp3", ".png"))
    print(json.dumps({"assets": manifest, "totalMediaBytes": total}, indent=2))


if __name__ == "__main__":
    main()

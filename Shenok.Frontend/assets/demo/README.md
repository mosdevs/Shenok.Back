# Bundled demo media

These are original synthetic soundscapes and geometric cover illustrations created
for Shenook's sample pages. They contain no narration, music recording, external
photo, or third-party sample. All media is bundled locally and needs no network
request to an external media host.

- `quiet-beginning.png`: sunrise over layered hills.
- `city-after-rain.png`: rainy skyline and pavement reflections.
- `garden-notes.png`: leaves, stems, and a warm morning sun.
- `quiet-beginning.mp3` (30 seconds): soft tonal pad and air texture.
- `slow-breath.mp3` (24 seconds): slow filtered-noise swells and low tones.
- `city-after-rain.mp3` (32 seconds): synthetic rain, drops, and a distant low hum.
- `evening-platform.mp3` (26 seconds): synthetic passing hum and soft air texture.
- `garden-notes.mp3` (28 seconds): warm tones, wind, and synthesized bird-like chirps.
- `morning-canopy.mp3` (22 seconds): light wind and synthesized bird-like chirps.

Regenerate and verify every asset from the frontend directory:

```text
python scripts/generate-demo-assets.py
```

The script uses only the Python standard library plus `ffmpeg` and `ffprobe` on
PATH. Audio synthesis uses fixed random seeds; output is mono MP3 at 64 kbps and
22,050 Hz. Exact MP3 bytes can vary with the installed FFmpeg/LAME version. The
script checks durations and codecs and decodes every MP3. Encoder padding can
make the reported MP3 container duration a few hundredths of a second longer
than the playable sample.

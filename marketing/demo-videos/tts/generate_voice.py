"""Generate the voiceover for every scene with F5-TTS and record each clip's length.

Reads src/scripts.json, writes public/audio/<video>/<scene>.mp3 and
src/durations.json (seconds per scene), which the Remotion timeline is built from.

Usage (from marketing/demo-videos, inside a venv with f5-tts installed):
    python tts/generate_voice.py [video ...]
"""
import json
import pathlib
import subprocess
import sys

import f5_tts
from f5_tts.api import F5TTS

ROOT = pathlib.Path(__file__).resolve().parent.parent
PKG = pathlib.Path(list(f5_tts.__path__)[0])
REF_AUDIO = str(PKG / "infer/examples/basic/basic_ref_en.wav")
REF_TEXT = "Some call me nature, others call me mother nature."
SPEED = 0.92  # slightly slower than default: calmer, and easier to follow on captions


def trim(src: pathlib.Path, dst: pathlib.Path) -> float:
    """Trim leading/trailing silence, normalise loudness, return duration in seconds."""
    af = (
        "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,"
        "areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse,"
        "loudnorm=I=-16:TP=-1.5:LRA=11"
    )
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-af", af, "-ar", "48000", "-c:a", "libmp3lame", "-b:a", "160k", str(dst)], check=True)
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(dst)],
        check=True, capture_output=True, text=True,
    )
    return round(float(out.stdout.strip()), 3)


def main() -> None:
    scripts = json.loads((ROOT / "src/scripts.json").read_text())
    dur_path = ROOT / "src/durations.json"
    durations = json.loads(dur_path.read_text()) if dur_path.exists() else {}
    wanted = sys.argv[1:] or list(scripts)
    tts = F5TTS(model="F5TTS_v1_Base")
    for video in wanted:
        out_dir = ROOT / "public/audio" / video
        out_dir.mkdir(parents=True, exist_ok=True)
        durations[video] = {}
        for scene in scripts[video]["scenes"]:
            raw = out_dir / f"{scene['id']}.raw.wav"
            final = out_dir / f"{scene['id']}.mp3"
            tts.infer(ref_file=REF_AUDIO, ref_text=REF_TEXT, gen_text=scene["say"],
                      file_wave=str(raw), speed=SPEED, seed=7, nfe_step=32)
            durations[video][scene["id"]] = trim(raw, final)
            raw.unlink()
            print(video, scene["id"], durations[video][scene["id"]], flush=True)
        dur_path.write_text(json.dumps(durations, indent=2) + "\n")


if __name__ == "__main__":
    main()

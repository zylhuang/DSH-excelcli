"""Compose the README demo from the real conditional-format recording.

The source is a full-desktop recording of DSH at the right edge and Excel
underneath. This script applies a truthful, variable time-lapse to the long
UI-building pause and adds the brand/caption frame around the captured pixels.
No table pixels are synthesized: every fill is Excel conditional formatting
responding to the excelcli value writes in the recording.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
RECORDING = ROOT / ".test-output" / "recording"
CORE_FRAMES = RECORDING / "core_frames"
OUT_FRAMES = RECORDING / "final_frames"

W, TOP, VIDEO_H, BOTTOM = 1600, 50, 956, 80
H = TOP + VIDEO_H + BOTTOM

# All raw times below are seconds on the ffmpeg capture timeline. Event tMs in
# events.json is measured from just before spawn; the first captured frame is
# about 0.02 s later on this run.
RAW_OFFSET = 0.02
RAW_START = 1.00
RAW_END = 24.67
FINAL_FPS = 15
FREEZE_START_SECONDS = 0.45
EXTRA_FINAL_HOLD_SECONDS = 0.0

FONT_BOLD = "C:/Windows/Fonts/seguisb.ttf"
FONT_SANS = "C:/Windows/Fonts/segoeui.ttf"
FONT_YAHEI = "C:/Windows/Fonts/msyh.ttc"
FONT_MONO_BOLD = "C:/Windows/Fonts/consolab.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def has_cjk(text: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in text)


def gradient(width: int, height: int, left: tuple[int, int, int], right: tuple[int, int, int]) -> Image.Image:
    image = Image.new("RGB", (width, height))
    pixels = image.load()
    for x in range(width):
        mix = x / max(1, width - 1)
        color = tuple(round(left[i] * (1 - mix) + right[i] * mix) for i in range(3))
        for y in range(height):
            pixels[x, y] = color
    return image


def make_segments(raw_time, raw_end: float):
    """Variable time-lapse: slow through value edits, fast through UI scaffolding."""
    r = raw_time
    return [
        ("prompt", RAW_START, r(1), 2.4),
        ("rename", r(1), r(2), 2.8),
        ("layout", r(2), r(3), 12.0),
        ("rules", r(3), r(8), 4.5),
        ("fill", r(8), r(16), 3.0),
        ("revise", r(16), r(18), 1.7),
        ("complete", r(18), r(20), 1.7),
        ("final", r(20), raw_end, 1.2),
    ]


def main() -> None:
    data = json.loads((RECORDING / "events.json").read_text(encoding="utf-8"))
    events = data["events"]
    # The prompt is context, not an excelcli command (older capture files may
    # have recorded it as kind=command).
    events[0]["kind"] = "intro"
    raw_time = lambda k: events[k]["tMs"] / 1000 + RAW_OFFSET
    segments = make_segments(raw_time, RAW_END)
    # Event 15 is a readback result, so event 20 is the final event; adjust the
    # final segment boundary to the true last event.
    segments[-1] = ("final", raw_time(20), RAW_END, 1.2)

    def raw_to_output(raw: float) -> float:
        out = FREEZE_START_SECONDS
        for _, start, end, speed in segments:
            if raw <= start:
                break
            out += (min(raw, end) - start) / speed
        return out

    total_duration = raw_to_output(RAW_END) + EXTRA_FINAL_HOLD_SECONDS
    total_frames = round(total_duration * FINAL_FPS)

    for index, item in enumerate(events):
        item["raw"] = round(raw_time(index), 3)
        item["out"] = 0.0 if index == 0 else round(raw_to_output(item["raw"]), 3)

    # Build the variable-speed silent core. Each trim is one continuous slice
    # of the actual capture; only the playback speed changes between slices.
    ffmpeg = os.environ.get("FFMPEG_BIN") or shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("Set FFMPEG_BIN to ffmpeg.exe")
    filters = []
    for i, (_, start, end, speed) in enumerate(segments):
        filters.append(f"[0:v]trim=start={start}:end={end},setpts=(PTS-STARTPTS)/{speed}[v{i}]")
    concat_in = "".join(f"[v{i}]" for i in range(len(segments)))
    filter_complex = ";".join(filters) + f";{concat_in}concat=n={len(segments)}:v=1:a=0,fps={FINAL_FPS}[out]"
    core = RECORDING / "core.mp4"
    subprocess.run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(RECORDING / "raw.mp4"),
        "-filter_complex", filter_complex, "-map", "[out]", "-an",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-pix_fmt", "yuv420p", str(core),
    ], check=True)
    if CORE_FRAMES.exists():
        shutil.rmtree(CORE_FRAMES)
    CORE_FRAMES.mkdir(parents=True)
    subprocess.run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(core),
        "-q:v", "2", str(CORE_FRAMES / "core_%04d.png"),
    ], check=True)
    core = sorted(CORE_FRAMES.glob("core_*.png"))
    if not core:
        raise SystemExit("No core frames found")

    freeze_frames = round(FREEZE_START_SECONDS * FINAL_FPS)
    composed_frames = freeze_frames + len(core) + round(EXTRA_FINAL_HOLD_SECONDS * FINAL_FPS)
    # Make the calculated total authoritative (ffmpeg may round the last frame).
    total_frames = composed_frames
    total_duration = total_frames / FINAL_FPS

    phase_events = [(event["out"], event["phase"]) for event in events if event.get("phase")]
    command_events = [event for event in events if event["kind"] == "command"]
    total_commands = len(command_events)

    OVERLAY_TOP = gradient(W, TOP, (9, 16, 30), (11, 55, 56))
    BOTTOM_BG = (8, 15, 28)
    title_font = font(FONT_BOLD, 19)
    mono_title_font = font(FONT_MONO_BOLD, 16)
    small_font = font(FONT_SANS, 14)
    phase_font = font(FONT_BOLD, 25)
    ticker_font_ascii = font(FONT_SANS, 16)
    ticker_font_cjk = font(FONT_YAHEI, 16)
    badge_font = font(FONT_BOLD, 14)
    step_font = font(FONT_MONO_BOLD, 16)

    def active_event(t: float) -> dict:
        chosen = events[0]
        for event in events:
            if event["out"] <= t + 1e-6:
                chosen = event
            else:
                break
        return chosen

    def active_phase(t: float) -> str:
        caption = phase_events[0][1]
        for start, candidate in phase_events:
            if start <= t + 1e-6:
                caption = candidate
        return caption

    # Friendly, truthful on-screen copy.
    display_phase = {
        "Build the summary model — formulas and number formats first":
            "Build the summary sheet from zero — layout, formulas, conditional rules",
        "Fill reported Q4 figures — conditional fills appear as values land":
            "Fill reported Q4 values — Excel conditional formats color every row",
        "Revise reported figures — the values change, colours and formulas follow":
            "Revise two reported values — colors and formulas follow instantly",
        "Mark regions DONE — conditional formatting turns statuses green":
            "Change only STATUS values — conditional formatting flips amber to green",
    }

    OUT_FRAMES.mkdir(parents=True, exist_ok=True)
    for old in OUT_FRAMES.glob("frame_*.png"):
        old.unlink()

    for frame_index in range(total_frames):
        t = frame_index / FINAL_FPS
        if frame_index < freeze_frames:
            capture = Image.open(core[0]).convert("RGB")
        elif frame_index < freeze_frames + len(core):
            capture = Image.open(core[frame_index - freeze_frames]).convert("RGB")
        else:
            capture = Image.open(core[-1]).convert("RGB")

        canvas = Image.new("RGB", (W, H), BOTTOM_BG)
        canvas.paste(OVERLAY_TOP, (0, 0))
        canvas.paste(capture.resize((W, VIDEO_H), Image.Resampling.LANCZOS), (0, TOP))
        draw = ImageDraw.Draw(canvas)

        # Top brand bar.
        draw.rounded_rectangle((22, 12, 52, 42), radius=8, fill=(13, 148, 136))
        draw.line((31, 20, 37, 27, 31, 34), fill=(240, 253, 250), width=3, joint="curve")
        draw.line((40, 21, 40, 33), fill=(240, 253, 250), width=3)
        x = 64
        draw.text((x, 12), "DSH agent", font=title_font, fill=(248, 250, 252))
        x += draw.textlength("DSH agent", font=title_font) + 12
        draw.text((x, 13), "×", font=title_font, fill=(100, 116, 139))
        x += draw.textlength("×", font=title_font) + 12
        draw.text((x, 14), "ExcelMcp excelcli", font=mono_title_font, fill=(94, 234, 212))
        x += draw.textlength("ExcelMcp excelcli", font=mono_title_font) + 15
        draw.text((x, 13), "·  live desktop Excel", font=small_font, fill=(148, 163, 184))
        right = "real recording  ·  time-lapse  ·  16 excelcli actions"
        draw.text((W - 22 - draw.textlength(right, font=small_font), 15), right, font=small_font, fill=(148, 163, 184))

        # Bottom caption bar.
        bar_y = TOP + VIDEO_H
        draw.rectangle((0, bar_y, W, H), fill=BOTTOM_BG)
        draw.rectangle((0, bar_y, W, bar_y + 2), fill=(15, 118, 110))
        draw.rounded_rectangle((22, bar_y + 17, 110, bar_y + 45), radius=8, fill=(15, 118, 110))
        badge = "AGENT"
        badge_w = draw.textlength(badge, font=badge_font)
        draw.text((22 + (88 - badge_w) / 2, bar_y + 20), badge, font=badge_font, fill=(204, 251, 241))

        phase = active_phase(t)
        phase = display_phase.get(phase, phase)
        draw.text((128, bar_y + 10), phase, font=phase_font, fill=(248, 250, 252))

        event = active_event(t)
        ticker = event["caption"]
        if event["kind"] == "result":
            ticker_color = (253, 230, 138)
        elif event["kind"] == "final":
            ticker = f"{total_commands} live excelcli actions  ·  data colors from conditional formatting only  ·  one already-open workbook"
            ticker_color = (94, 234, 212)
        else:
            ticker_color = (147, 197, 253)
        ticker_font = ticker_font_cjk if has_cjk(ticker) else ticker_font_ascii
        # Long tickers are kept inside the bar with a slightly smaller CJK face.
        max_width = W - 128 - 150
        if draw.textlength(ticker, font=ticker_font) > max_width:
            ticker_font = font(FONT_YAHEI if has_cjk(ticker) else FONT_SANS, 14)
        draw.text((128, bar_y + 44), ticker, font=ticker_font, fill=ticker_color)

        step = sum(1 for command in command_events if command["out"] <= t + 1e-6)
        step_text = f"{step:02d} / {total_commands:02d}"
        draw.text((W - 24 - draw.textlength(step_text, font=step_font), bar_y + 16), step_text, font=step_font, fill=(94, 234, 212))
        draw.rounded_rectangle((22, H - 6, W - 22, H - 3), radius=1, fill=(30, 41, 59))
        if step > 0:
            fill_to = 22 + (W - 44) * (step / total_commands)
            draw.rounded_rectangle((22, H - 6, fill_to, H - 3), radius=1, fill=(45, 212, 191))

        canvas.save(OUT_FRAMES / f"frame_{frame_index:04d}.png", optimize=False)

    timeline = {
        "fps": FINAL_FPS,
        "totalFrames": total_frames,
        "durationSeconds": round(total_duration, 3),
        "freezeStart": FREEZE_START_SECONDS,
        "rawOffset": RAW_OFFSET,
        "segments": [{"name": name, "rawStart": start, "rawEnd": end, "speed": speed} for name, start, end, speed in segments],
        "events": events,
    }
    (RECORDING / "timeline.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"composed {total_frames} frames, {total_duration:.3f}s")


if __name__ == "__main__":
    main()

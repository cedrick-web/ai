from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any


def build_probe_args(ffprobe_path: str, input_path: Path) -> list[str]:
    return [
        ffprobe_path,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(input_path),
    ]


def build_thumbnail_args(
    ffmpeg_path: str,
    input_path: Path,
    output_path: Path,
    seek_seconds: float = 0.5,
) -> list[str]:
    safe_seek = max(0.0, min(seek_seconds, 36000.0))
    return [
        ffmpeg_path,
        "-y",
        "-ss",
        f"{safe_seek:.3f}",
        "-i",
        str(input_path),
        "-frames:v",
        "1",
        "-vf",
        "scale=480:-2",
        "-q:v",
        "4",
        str(output_path),
    ]


def build_proxy_args(
    ffmpeg_path: str,
    input_path: Path,
    output_path: Path,
    max_height: int = 480,
) -> list[str]:
    safe_height = max(240, min(max_height, 720))
    return [
        ffmpeg_path,
        "-y",
        "-i",
        str(input_path),
        "-vf",
        f"scale=-2:{safe_height}",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "28",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-movflags",
        "+faststart",
        str(output_path),
    ]


def run_probe(ffprobe_path: str, input_path: Path, timeout_seconds: int = 30) -> dict[str, Any]:
    args = build_probe_args(ffprobe_path, input_path)
    result = subprocess.run(
        args,
        shell=False,
        capture_output=True,
        text=True,
        timeout=timeout_seconds,
        check=True,
    )
    return json.loads(result.stdout or "{}")

from __future__ import annotations

import json
import re
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path

ALLOWED_TEMPLATES = frozenset({"studio_turntable", "neon_logo_extrude", "product_pedestal"})
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


@dataclass(frozen=True)
class BlenderSceneParams:
    templateId: str
    width: int = 1280
    height: int = 720
    frameCount: int = 60
    samples: int = 16
    primaryColorHex: str = "#38BDF8"
    cameraOrbitDegrees: float = 45.0

    def __post_init__(self) -> None:
        if self.templateId not in ALLOWED_TEMPLATES:
            raise ValueError(f"Unsupported templateId: {self.templateId}")
        if not (320 <= self.width <= 1920) or not (240 <= self.height <= 1080):
            raise ValueError("Resolution out of bounds")
        if not (1 <= self.frameCount <= 300) or not (4 <= self.samples <= 128):
            raise ValueError("Frame count or samples out of bounds")
        if not HEX_COLOR_RE.match(self.primaryColorHex):
            raise ValueError("Invalid primaryColorHex")
        if not (-360.0 <= self.cameraOrbitDegrees <= 360.0):
            raise ValueError("cameraOrbitDegrees out of bounds")


def build_blender_args(
    blender_path: str,
    script_path: Path,
    params_path: Path,
    output_pattern: Path,
) -> list[str]:
    return [
        blender_path,
        "-b",
        "-noaudio",
        "--python",
        str(script_path),
        "--",
        "--params",
        str(params_path),
        "--output",
        str(output_pattern),
    ]


def run_blender_job(
    blender_path: str,
    script_path: Path,
    params: BlenderSceneParams,
    job_dir: Path,
    timeout_seconds: int = 900,
) -> Path:
    params_path = job_dir / "scene_params.json"
    params_path.write_text(json.dumps(asdict(params), indent=2), encoding="utf-8")
    output_pattern = job_dir / "frames" / "frame_####.png"
    output_pattern.parent.mkdir(parents=True, exist_ok=True)
    args = build_blender_args(blender_path, script_path, params_path, output_pattern)
    subprocess.run(args, shell=False, timeout=timeout_seconds, check=True)
    return output_pattern.parent

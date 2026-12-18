import importlib.util
import os
import re
import shutil
import socket
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional


def detect_worker_platform() -> str:
    return "windows" if os.name == "nt" else "linux"


def auto_discover_executable(tool_name: str) -> Optional[str]:
    found = shutil.which(tool_name)
    if found:
        return found
    for candidate in (f"/usr/bin/{tool_name}", f"/usr/local/bin/{tool_name}", f"/opt/homebrew/bin/{tool_name}"):
        if Path(candidate).is_file():
            return candidate
    return None


@dataclass(frozen=True)
class WorkerConfig:
    ffmpeg_path: Optional[str]
    ffprobe_path: Optional[str]
    blender_path: Optional[str]
    worker_id: str
    worker_platform: str
    host: str
    port: int
    auth_token: Optional[str]
    workspace_dir: Path
    max_concurrent_jobs: int
    job_timeout_seconds: int


def load_config(
    *,
    ffmpeg_path: Optional[str] = None,
    ffprobe_path: Optional[str] = None,
    blender_path: Optional[str] = None,
    worker_id: Optional[str] = None,
    worker_platform: Optional[str] = None,
    workspace_dir: Optional[str] = None,
    auth_token: Optional[str] = None,
    max_concurrent_jobs: Optional[int] = None,
    job_timeout_seconds: int = 1800,
    auto_discover: bool = True,
) -> WorkerConfig:
    platform_name = worker_platform if worker_platform in ("windows", "linux") else detect_worker_platform()
    default_workspace = "/tmp/ai-video-studio-work" if platform_name == "linux" and os.access("/tmp", os.W_OK) else "./worker/workspace"
    workspace = Path(workspace_dir or default_workspace).resolve()
    workspace.mkdir(parents=True, exist_ok=True)

    resolved_ffmpeg = ffmpeg_path if ffmpeg_path is not None else (auto_discover_executable("ffmpeg") if auto_discover else None)
    resolved_ffprobe = ffprobe_path if ffprobe_path is not None else (auto_discover_executable("ffprobe") if auto_discover else None)
    resolved_blender = blender_path if blender_path is not None else (auto_discover_executable("blender") if auto_discover else None)

    hostname = re.sub(r"[^a-zA-Z0-9_-]", "", socket.gethostname() or "")[:24]
    default_worker_id = f"{hostname or platform_name}-worker"
    cpu_default = max(1, min(4, (os.cpu_count() or 2) // 2))

    return WorkerConfig(
        ffmpeg_path=resolved_ffmpeg,
        ffprobe_path=resolved_ffprobe,
        blender_path=resolved_blender,
        worker_id=(worker_id or default_worker_id).strip() or default_worker_id,
        worker_platform=platform_name,
        host="127.0.0.1",
        port=8090,
        auth_token=auth_token.strip() if auth_token else None,
        workspace_dir=workspace,
        max_concurrent_jobs=max(1, max_concurrent_jobs if max_concurrent_jobs is not None else cpu_default),
        job_timeout_seconds=max(60, job_timeout_seconds),
    )


def resolve_configured_executable(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned or re.search(r"[;&|`$<>!?\n\r]", cleaned):
        return None
    if "/" in cleaned or "\\" in cleaned:
        p = Path(cleaned)
        return str(p) if p.exists() else None
    return shutil.which(cleaned)


def _check_binary_version(executable: Optional[str], flag: str = "-version") -> tuple[bool, str]:
    resolved = resolve_configured_executable(executable)
    if not resolved:
        return False, ""
    try:
        res = subprocess.run(
            [resolved, flag],
            shell=False,
            capture_output=True,
            text=True,
            timeout=4,
            check=True,
        )
        return True, res.stdout or ""
    except (OSError, subprocess.SubprocessError):
        return False, ""


def probe_worker_capabilities(cfg: WorkerConfig) -> dict[str, Any]:
    ffmpeg_ok, _ = _check_binary_version(cfg.ffmpeg_path, "-version")
    ffprobe_ok, _ = _check_binary_version(cfg.ffprobe_path, "-version")
    blender_ok, _ = _check_binary_version(cfg.blender_path, "--version")

    filters: list[str] = []
    if ffmpeg_ok and cfg.ffmpeg_path:
        resolved = resolve_configured_executable(cfg.ffmpeg_path)
        if resolved:
            try:
                res = subprocess.run(
                    [resolved, "-filters"],
                    shell=False,
                    capture_output=True,
                    text=True,
                    timeout=4,
                    check=True,
                )
                for fname in ("overlay", "chromakey", "colorkey", "drawtext", "eq", "gblur", "xfade"):
                    if re.search(rf"\b{fname}\b", res.stdout or ""):
                        filters.append(fname)
            except (OSError, subprocess.SubprocessError):
                pass

    opencv_ok = importlib.util.find_spec("cv2") is not None
    video_processing_enabled = ffmpeg_ok and ffprobe_ok

    if video_processing_enabled:
        message = f"Worker '{cfg.worker_id}' ({cfg.worker_platform}) reports FFmpeg and FFprobe ready."
    elif not cfg.ffmpeg_path and not cfg.ffprobe_path:
        message = (
            f"Worker '{cfg.worker_id}' ({cfg.worker_platform}) did not detect FFmpeg or FFprobe on system PATH; "
            "video processing disabled."
        )
    else:
        message = (
            f"Worker '{cfg.worker_id}' ({cfg.worker_platform}) missing valid binaries "
            f"(FFmpeg: {'ready' if ffmpeg_ok else 'unavailable'}, FFprobe: {'ready' if ffprobe_ok else 'unavailable'})."
        )

    return {
        "ok": True,
        "workerId": cfg.worker_id,
        "platform": cfg.worker_platform,
        "ffmpegAvailable": ffmpeg_ok,
        "ffprobeAvailable": ffprobe_ok,
        "videoProcessingEnabled": video_processing_enabled,
        "ffmpegFilters": filters,
        "blenderAvailable": blender_ok,
        "opencvAvailable": opencv_ok,
        "message": message,
    }

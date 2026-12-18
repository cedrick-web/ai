from __future__ import annotations

import argparse
import hmac
import json
import logging
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional

# Support direct execution (`python3 worker/app/main.py`) as well as module execution (`python3 -m app.main`)
_WORKER_ROOT = str(Path(__file__).resolve().parents[1])
if _WORKER_ROOT not in sys.path:
    sys.path.insert(0, _WORKER_ROOT)

from app.config import WorkerConfig, load_config, probe_worker_capabilities
from app.validators import RenderJobPayload

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("ai-video-studio-worker")


def validate_and_log_job(raw_payload: dict) -> RenderJobPayload:
    payload = RenderJobPayload.validate_dict(raw_payload)
    payload.verify_asset_ownership()
    return payload


def create_health_handler(cfg: WorkerConfig):
    class WorkerHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:
            logger.info("HTTP %s", format % args)

        def _authorized(self) -> bool:
            if not cfg.auth_token:
                return True
            header = self.headers.get("Authorization", "")
            expected = f"Bearer {cfg.auth_token}"
            return hmac.compare_digest(header, expected)

        def do_GET(self) -> None:
            if self.path not in ("/health", "/capabilities"):
                self.send_response(404)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "Not found"}).encode("utf-8"))
                return

            if not self._authorized():
                self.send_response(401)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "Unauthorized"}).encode("utf-8"))
                return

            report = probe_worker_capabilities(cfg)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(report).encode("utf-8"))

    return WorkerHandler


def run_worker_server(cfg: Optional[WorkerConfig] = None) -> None:
    config = cfg or load_config()
    report = probe_worker_capabilities(config)
    logger.info(
        "Worker %s (%s) listening on http://%s:%d | videoProcessingEnabled=%s",
        config.worker_id,
        config.worker_platform,
        config.host,
        config.port,
        report["videoProcessingEnabled"],
    )

    server = ThreadingHTTPServer((config.host, config.port), create_health_handler(config))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("Shutting down worker server.")
    finally:
        server.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description="AI Video Studio auto-discovering rendering worker")
    parser.add_argument("--check", action="store_true", help="Print JSON capability report and exit cleanly")
    parser.add_argument("--workspace", default=None, help="Optional workspace directory path")
    parser.add_argument("--ffmpeg", default=None, help="Optional explicit FFmpeg binary path")
    parser.add_argument("--ffprobe", default=None, help="Optional explicit FFprobe binary path")
    parser.add_argument("--blender", default=None, help="Optional explicit Blender binary path")
    parser.add_argument("--worker-id", default=None, help="Optional worker label")
    parser.add_argument("--max-jobs", type=int, default=None, help="Max concurrent jobs")
    parser.add_argument("--timeout", type=int, default=1800, help="Job timeout in seconds")
    args = parser.parse_args()

    cfg = load_config(
        ffmpeg_path=args.ffmpeg,
        ffprobe_path=args.ffprobe,
        blender_path=args.blender,
        worker_id=args.worker_id,
        workspace_dir=args.workspace,
        max_concurrent_jobs=args.max_jobs,
        job_timeout_seconds=args.timeout,
    )
    if args.check:
        print(json.dumps(probe_worker_capabilities(cfg), indent=2))
        return

    run_worker_server(cfg)


if __name__ == "__main__":
    main()

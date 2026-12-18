import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

WORKER_DIR = Path(__file__).resolve().parents[1]
if str(WORKER_DIR) not in sys.path:
    sys.path.insert(0, str(WORKER_DIR))

from worker.app.config import load_config, probe_worker_capabilities
from worker.app.validators import RenderJobPayload, resolve_confined_path
from worker.engines.ffmpeg_engine import build_probe_args, build_thumbnail_args, build_proxy_args
from worker.engines.blender_engine import BlenderSceneParams, build_blender_args


class WorkerValidationTests(unittest.TestCase):
    def test_load_config_allows_missing_ffmpeg_and_ffprobe(self) -> None:
        cfg = load_config(worker_platform="windows", auto_discover=False)
        self.assertIsNone(cfg.ffmpeg_path)
        self.assertIsNone(cfg.ffprobe_path)
        self.assertIsNone(cfg.blender_path)
        self.assertEqual(cfg.worker_platform, "windows")
        report = probe_worker_capabilities(cfg)
        self.assertTrue(report["ok"])
        self.assertFalse(report["ffmpegAvailable"])
        self.assertFalse(report["ffprobeAvailable"])
        self.assertFalse(report["videoProcessingEnabled"])

    def test_probe_rejects_missing_configured_executable_paths(self) -> None:
        cfg = load_config(
            ffmpeg_path="/nonexistent/fake/ffmpeg.exe",
            ffprobe_path="/nonexistent/fake/ffprobe.exe",
            worker_platform="linux",
            auto_discover=False,
        )
        report = probe_worker_capabilities(cfg)
        self.assertEqual(report["platform"], "linux")
        self.assertFalse(report["ffmpegAvailable"])
        self.assertFalse(report["ffprobeAvailable"])
        self.assertFalse(report["videoProcessingEnabled"])

    def test_rejects_unknown_job_type(self) -> None:
        with self.assertRaises(ValueError):
            RenderJobPayload.validate_dict(
                {
                    "schemaVersion": 1,
                    "jobId": str(uuid4()),
                    "ownerId": str(uuid4()),
                    "projectId": str(uuid4()),
                    "jobType": "run_arbitrary_shell",
                    "assets": [],
                }
            )

    def test_rejects_cross_owner_asset_path(self) -> None:
        owner_id = uuid4()
        other_id = uuid4()
        payload = RenderJobPayload.validate_dict(
            {
                "schemaVersion": 1,
                "jobId": str(uuid4()),
                "ownerId": str(owner_id),
                "projectId": str(uuid4()),
                "jobType": "ffmpeg_export",
                "assets": [
                    {
                        "assetId": str(uuid4()),
                        "bucket": "source-media",
                        "storagePath": f"{other_id}/proj/asset/source.mp4",
                    }
                ],
            }
        )
        with self.assertRaises(ValueError):
            payload.verify_asset_ownership()

    def test_rejects_path_traversal(self) -> None:
        base = Path("/tmp/worker-test-base")
        with self.assertRaises(ValueError):
            resolve_confined_path(base, "../../etc/passwd")

    def test_ffmpeg_args_are_list_without_shell(self) -> None:
        args = build_thumbnail_args("ffmpeg", Path("in.mp4"), Path("out.jpg"), 1.25)
        self.assertEqual(args[0], "ffmpeg")
        self.assertIn("-frames:v", args)
        probe = build_probe_args("ffprobe", Path("in.mp4"))
        self.assertEqual(probe[0], "ffprobe")
        proxy = build_proxy_args("ffmpeg", Path("in.mp4"), Path("proxy.mp4"), 480)
        self.assertIn("libx264", proxy)

    def test_blender_params_validation(self) -> None:
        params = BlenderSceneParams(
            templateId="studio_turntable",
            width=1280,
            height=720,
            frameCount=48,
            samples=16,
            primaryColorHex="#38BDF8",
        )
        self.assertEqual(params.templateId, "studio_turntable")
        args = build_blender_args("blender", Path("scene.py"), Path("params.json"), Path("out_####.png"))
        self.assertEqual(args[0], "blender")
        self.assertIn("-b", args)


if __name__ == "__main__":
    unittest.main()

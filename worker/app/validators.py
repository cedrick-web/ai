from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from uuid import UUID

ALLOWED_JOB_TYPES = frozenset({
    "probe_media",
    "create_thumbnail",
    "create_proxy",
    "ffmpeg_export",
    "opencv_track",
    "blender_render",
    "composite_layers",
})

ALLOWED_BUCKETS = frozenset({"source-media", "project-files", "proxy-media", "renders"})
SAFE_PATH_RE = re.compile(r"^[a-zA-Z0-9._/\-]+$")


@dataclass(frozen=True)
class AssetRef:
    assetId: UUID
    bucket: str
    storagePath: str

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "AssetRef":
        asset_id = UUID(str(data.get("assetId", "")))
        bucket = str(data.get("bucket", ""))
        if bucket not in ALLOWED_BUCKETS:
            raise ValueError(f"Disallowed bucket: {bucket}")
        storage_path = str(data.get("storagePath", ""))
        if len(storage_path) < 5 or len(storage_path) > 512:
            raise ValueError("Invalid storagePath length")
        if ".." in storage_path or storage_path.startswith("/") or "\\" in storage_path:
            raise ValueError("Unsafe storage path")
        if not SAFE_PATH_RE.match(storage_path):
            raise ValueError("Storage path contains disallowed characters")
        return cls(assetId=asset_id, bucket=bucket, storagePath=storage_path)


@dataclass(frozen=True)
class RenderJobPayload:
    schemaVersion: int
    jobId: UUID
    ownerId: UUID
    projectId: UUID
    jobType: str
    assets: list[AssetRef] = field(default_factory=list)

    @classmethod
    def validate_dict(cls, data: dict[str, Any]) -> "RenderJobPayload":
        schema_version = int(data.get("schemaVersion", 0))
        if schema_version < 1 or schema_version > 2:
            raise ValueError("Unsupported schemaVersion")
        job_id = UUID(str(data.get("jobId", "")))
        owner_id = UUID(str(data.get("ownerId", "")))
        project_id = UUID(str(data.get("projectId", "")))
        job_type = str(data.get("jobType", ""))
        if job_type not in ALLOWED_JOB_TYPES:
            raise ValueError(f"Unsupported jobType: {job_type}")
        raw_assets = data.get("assets") or []
        assets = [AssetRef.from_dict(item) for item in raw_assets]
        return cls(
            schemaVersion=schema_version,
            jobId=job_id,
            ownerId=owner_id,
            projectId=project_id,
            jobType=job_type,
            assets=assets,
        )

    def verify_asset_ownership(self) -> None:
        owner_prefix = f"{self.ownerId}/"
        for asset in self.assets:
            if not asset.storagePath.startswith(owner_prefix):
                raise ValueError(f"Asset {asset.assetId} path is outside owner prefix")


def resolve_confined_path(base_dir: Path, relative_path: str) -> Path:
    base_resolved = base_dir.resolve()
    candidate = (base_resolved / relative_path).resolve()
    if candidate != base_resolved and not str(candidate).startswith(str(base_resolved) + "/"):
        raise ValueError("Path escapes job scratch directory")
    return candidate

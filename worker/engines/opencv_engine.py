from __future__ import annotations

from pydantic import BaseModel, Field


class TrackRequest(BaseModel):
    startFrame: int = Field(ge=0)
    endFrame: int = Field(ge=1)
    roiX: float = Field(ge=0.0, le=1.0)
    roiY: float = Field(ge=0.0, le=1.0)
    roiWidth: float = Field(gt=0.01, le=1.0)
    roiHeight: float = Field(gt=0.01, le=1.0)


def is_opencv_available() -> bool:
    try:
        import cv2  # noqa: F401
        return True
    except ImportError:
        return False

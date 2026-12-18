export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface ThreeObjectKeyframe {
  frame: number;
  position: Vec3Tuple;
  rotation: Vec3Tuple; // radians
  scale: number;
}

export type CameraRigPath = 'manual' | 'turntable_360' | 'crane_reveal' | 'dolly_push';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function upsertThreeKeyframe(
  keyframes: ThreeObjectKeyframe[],
  next: ThreeObjectKeyframe,
): ThreeObjectKeyframe[] {
  const frame = Math.max(0, Math.round(next.frame));
  const filtered = keyframes.filter((k) => k.frame !== frame);
  filtered.push({
    frame,
    position: { ...next.position },
    rotation: { ...next.rotation },
    scale: Math.max(0.1, Math.min(5, next.scale)),
  });
  return filtered.sort((a, b) => a.frame - b.frame);
}

export function removeThreeKeyframe(
  keyframes: ThreeObjectKeyframe[],
  frame: number,
): ThreeObjectKeyframe[] {
  const f = Math.round(frame);
  return keyframes.filter((k) => k.frame !== f);
}

export function evaluateThreeKeyframes(
  keyframes: ThreeObjectKeyframe[],
  frame: number,
  fallback: { position: Vec3Tuple; rotation: Vec3Tuple; scale: number },
): { position: Vec3Tuple; rotation: Vec3Tuple; scale: number } {
  if (!keyframes || keyframes.length === 0) {
    return {
      position: { ...fallback.position },
      rotation: { ...fallback.rotation },
      scale: fallback.scale,
    };
  }
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) {
    return {
      position: { ...sorted[0].position },
      rotation: { ...sorted[0].rotation },
      scale: sorted[0].scale,
    };
  }
  const last = sorted[sorted.length - 1];
  if (frame >= last.frame) {
    return {
      position: { ...last.position },
      rotation: { ...last.rotation },
      scale: last.scale,
    };
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const span = Math.max(1, b.frame - a.frame);
      const t = smoothstep01((frame - a.frame) / span);
      return {
        position: {
          x: lerp(a.position.x, b.position.x, t),
          y: lerp(a.position.y, b.position.y, t),
          z: lerp(a.position.z, b.position.z, t),
        },
        rotation: {
          x: lerp(a.rotation.x, b.rotation.x, t),
          y: lerp(a.rotation.y, b.rotation.y, t),
          z: lerp(a.rotation.z, b.rotation.z, t),
        },
        scale: lerp(a.scale, b.scale, t),
      };
    }
  }
  return {
    position: { ...fallback.position },
    rotation: { ...fallback.rotation },
    scale: fallback.scale,
  };
}

export function evaluateCameraRigPose(
  path: CameraRigPath,
  frame: number,
  totalFrames: number,
): { pos: [number, number, number]; target: [number, number, number] } | null {
  if (path === 'manual') return null;
  const u = Math.max(0, Math.min(1, frame / Math.max(1, totalFrames)));
  if (path === 'turntable_360') {
    const angle = u * Math.PI * 2 + 0.65;
    const radius = 5.1;
    return {
      pos: [Math.cos(angle) * radius, 2.25, Math.sin(angle) * radius],
      target: [0, 0.72, 0],
    };
  }
  if (path === 'crane_reveal') {
    const s = smoothstep01(u);
    const angle = lerp(-0.55, 0.75, s);
    const radius = lerp(3.4, 5.4, s);
    return {
      pos: [Math.sin(angle) * radius, lerp(0.55, 3.25, s), Math.cos(angle) * radius],
      target: [0, lerp(0.45, 0.85, s), 0],
    };
  }
  // dolly_push
  const s = smoothstep01(u);
  return {
    pos: [lerp(2.4, 0.95, s), lerp(1.85, 1.15, s), lerp(5.6, 2.35, s)],
    target: [0, lerp(0.65, 0.88, s), 0],
  };
}

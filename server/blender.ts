import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import {
  generateFullBlenderScenePython,
  type BlenderEngineId,
  type BlenderExportObjectInput,
} from '../src/lib/threeBuilder.ts';

const execFileAsync = promisify(execFile);

export async function findBlenderBinary(): Promise<string | null> {
  const candidates = ['/usr/bin/blender', '/usr/local/bin/blender', '/opt/homebrew/bin/blender', 'blender'];
  for (const bin of candidates) {
    if (bin.includes('/') && !fs.existsSync(bin)) continue;
    try {
      await execFileAsync(bin, ['--version'], { timeout: 4000 });
      return bin;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function checkBlenderAvailable(): Promise<boolean> {
  return (await findBlenderBinary()) !== null;
}

export async function checkPythonAvailable(): Promise<{
  pythonAvailable: boolean;
  opencvAvailable: boolean;
}> {
  try {
    await execFileAsync('python3', ['--version'], { timeout: 3000 });
  } catch {
    return { pythonAvailable: false, opencvAvailable: false };
  }

  try {
    await execFileAsync('python3', ['-c', 'import cv2'], { timeout: 3000 });
    return { pythonAvailable: true, opencvAvailable: true };
  } catch {
    return { pythonAvailable: true, opencvAvailable: false };
  }
}

export function buildBlenderPythonScript(params: {
  templateId:
    | 'studio_turntable'
    | 'neon_logo_extrude'
    | 'product_pedestal'
    | 'orbital_hologram'
    | 'cyber_mech_core'
    | 'aurora_portal';
  titleText: string;
  width: number;
  height: number;
  frameCount: number;
  samples: number;
  primaryColorHex: string;
  cameraOrbitDegrees: number;
  finish?: 'titanium' | 'gold' | 'crimson' | 'sapphire' | 'carbon';
  bloomStrength?: number;
  renderEngine?: BlenderEngineId;
  transparentFilm?: boolean;
  objects?: BlenderExportObjectInput[];
}): string {
  return generateFullBlenderScenePython({
    templateId: params.templateId,
    titleText: params.titleText,
    width: params.width,
    height: params.height,
    frameCount: params.frameCount,
    samples: params.samples,
    primaryColorHex: params.primaryColorHex,
    cameraOrbitDegrees: params.cameraOrbitDegrees,
    finish: params.finish ?? 'titanium',
    bloomStrength: params.bloomStrength ?? 0.45,
    renderEngine: params.renderEngine ?? 'CYCLES',
    transparentFilm: params.transparentFilm ?? true,
    objects: params.objects,
  });
}

export async function executeBlenderScript(params: {
  scriptPath: string;
  outputPattern: string;
  timeoutMs?: number;
}): Promise<void> {
  const blenderBin = await findBlenderBinary();
  if (!blenderBin) {
    throw new Error('Blender binary not available on this host');
  }
  await execFileAsync(
    blenderBin,
    ['-b', '-noaudio', '--python', params.scriptPath, '-o', params.outputPattern, '-a'],
    { timeout: params.timeoutMs ?? 600_000 },
  );
}

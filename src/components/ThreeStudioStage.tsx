import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Layers,
  Palette,
  SlidersHorizontal,
  Video,
} from 'lucide-react';
import {
  buildProceduralThreeRig,
  detectSoftwareWebGL,
  THREE_CAMERA_PRESETS,
  THREE_FINISH_SWATCHES,
  THREE_MOOD_PRESETS,
  THREE_RIG_PRESETS,
  type ThreeCameraPreset,
  type ThreeLightingMood,
  type ThreeMaterialFinish,
  type ThreeRigBuildResult,
  type ThreeRigId,
  type ThreeSceneParams,
} from '../lib/threeScenes';

// Pre-allocated math helpers outside the render loop (zero per-frame GC)
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

interface ThreeStudioStageProps {
  initialTitle?: string;
  initialRig?: ThreeRigId;
  initialAccentHex?: string;
  compact?: boolean;
  onBakeStill?: (blob: Blob, filename: string) => Promise<void>;
  onBakeVideo?: (blob: Blob, filename: string) => Promise<void>;
}

export function ThreeStudioStage({
  initialTitle = 'AI VIDEO STUDIO',
  initialRig = 'studio_turntable',
  initialAccentHex = '#38BDF8',
  compact = false,
  onBakeStill,
  onBakeVideo,
}: ThreeStudioStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [params, setParams] = useState<ThreeSceneParams>({
    rigId: initialRig,
    titleText: initialTitle,
    accentHex: initialAccentHex,
    finish: 'titanium',
    mood: 'studio',
    cameraPreset: 'hero',
    explode: 0,
    speed: 1,
    autoOrbit: true,
  });

  const [dockTab, setDockTab] = useState<'scene' | 'style' | 'camera'>('scene');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [baking, setBaking] = useState<'still' | 'video' | null>(null);
  const [bakeNotice, setBakeNotice] = useState<string | null>(null);

  // Mutable refs accessed inside stable WebGL loop without re-mounting canvas
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const cameraTransitionRef = useRef<{
    active: boolean;
    preset: ThreeCameraPreset;
  }>({ active: true, preset: 'hero' });

  const explodeProgressRef = useRef(0);

  const webglHandlesRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    keyLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    rimLight: THREE.DirectionalLight;
    rigResult: ThreeRigBuildResult | null;
    isSoftwareGl: boolean;
    rebuildRig: (next: ThreeSceneParams) => void;
    applyMood: (moodId: ThreeLightingMood) => void;
  } | null>(null);

  const updateParam = useCallback(<K extends keyof ThreeSceneParams>(key: K, value: ThreeSceneParams[K]) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  }, []);

  // Keyboard shortcut 'H' to toggle Zen Cinema mode cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey) {
        setDockCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initialize Three.js WebGL stage once inside empty mountRef
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initialMood = THREE_MOOD_PRESETS[0];
    scene.background = new THREE.Color(initialMood.bgHex);
    scene.fog = new THREE.FogExp2(initialMood.bgHex, initialMood.fogDensity);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(...THREE_CAMERA_PRESETS.hero.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...THREE_CAMERA_PRESETS.hero.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.6;
    controls.maxDistance = 11;
    controls.maxPolarAngle = Math.PI * 0.49;

    // Cancel scripted camera transition immediately on user drag/zoom
    const onControlStart = () => {
      cameraTransitionRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // Mandatory Studio PMREM Environment Reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // 3-Point Warm/Cool Studio Rig + Infinite Horizon Stage Floor
    const hemiLight = new THREE.HemisphereLight(initialMood.skyColor, initialMood.groundColor, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initialMood.keyColor, initialMood.keyIntensity);
    keyLight.position.set(4.5, 6.5, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -3.5;
    keyLight.shadow.camera.right = 3.5;
    keyLight.shadow.camera.top = 3.5;
    keyLight.shadow.camera.bottom = -3.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initialMood.rimColor, 1.35);
    rimLight.position.set(-4.2, 3.2, -3.6);
    scene.add(rimLight);

    const extraDisposables: Array<{ dispose: () => void }> = [envTarget];
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softboxA = new THREE.RectAreaLight(0xffffff, 2.2, 3.2, 1.6);
      softboxA.position.set(-3.4, 2.8, 2.2);
      softboxA.lookAt(0, 0.9, 0);
      scene.add(softboxA);
    }

    // Infinite Horizon Matte Studio Floor + Radial Polar Grid
    const floorGeo = new THREE.CircleGeometry(28, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0b101b,
      roughness: 0.9,
      metalness: 0.12,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    extraDisposables.push(floorGeo, floorMat);

    const gridHelper = new THREE.PolarGridHelper(4.8, 12, 6, 48, 0x334155, 0x1e293b);
    gridHelper.position.y = 0.002;
    scene.add(gridHelper);
    extraDisposables.push(gridHelper);

    const disposeRig = (rig: ThreeRigBuildResult | null) => {
      if (!rig) return;
      scene.remove(rig.root);
      for (const d of rig.disposables) {
        d.dispose();
      }
    };

    let currentRig: ThreeRigBuildResult | null = null;
    const rebuildRig = (next: ThreeSceneParams) => {
      disposeRig(currentRig);
      currentRig = buildProceduralThreeRig(next, renderer, isSoftwareGl);
      scene.add(currentRig.root);
      if (webglHandlesRef.current) {
        webglHandlesRef.current.rigResult = currentRig;
      }
    };

    const applyMood = (moodId: ThreeLightingMood) => {
      const m = THREE_MOOD_PRESETS.find((item) => item.id === moodId) || THREE_MOOD_PRESETS[0];
      (scene.background as THREE.Color).setHex(m.bgHex);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(m.bgHex);
        scene.fog.density = m.fogDensity;
      }
      floorMat.color.setHex(m.bgHex);
      keyLight.color.setHex(m.keyColor);
      keyLight.intensity = m.keyIntensity;
      hemiLight.color.setHex(m.skyColor);
      hemiLight.groundColor.setHex(m.groundColor);
      rimLight.color.setHex(m.rimColor);
    };

    rebuildRig(paramsRef.current);
    applyMood(paramsRef.current.mood);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    webglHandlesRef.current = {
      renderer,
      scene,
      camera,
      controls,
      keyLight,
      hemiLight,
      rimLight,
      rigResult: currentRig,
      isSoftwareGl,
      rebuildRig,
      applyMood,
    };

    // ResizeObserver keeps viewport crisp without stretching
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.round(entry.contentRect.width), 240);
        const h = Math.max(Math.round(entry.contentRect.height), 180);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const p = paramsRef.current;

      // Smooth damped camera preset transitions
      if (cameraTransitionRef.current.active) {
        const preset = THREE_CAMERA_PRESETS[cameraTransitionRef.current.preset];
        _camGoal.set(preset.pos[0], preset.pos[1], preset.pos[2]);
        _targetGoal.set(preset.target[0], preset.target[1], preset.target[2]);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 5.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetGoal.x, 6.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetGoal.y, 6.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetGoal.z, 6.5, dt);
        if (camera.position.distanceTo(_camGoal) < 0.025) {
          cameraTransitionRef.current.active = false;
        }
      }

      // Smooth damped exploded-view separation & procedural rig rotation
      explodeProgressRef.current = THREE.MathUtils.damp(
        explodeProgressRef.current,
        p.explode,
        7.0,
        dt,
      );

      if (currentRig) {
        if (p.autoOrbit) {
          currentRig.root.rotation.y += dt * 0.35 * p.speed;
        }
        const parts = currentRig.animatedParts;
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          const dir = i % 2 === 0 ? 1 : -1;
          part.rotation.y += dt * (0.45 + i * 0.14) * dir * p.speed;
          if (i > 0 && i < 3) {
            part.rotation.x += dt * 0.22 * dir * p.speed;
          }
        }
        const ex = explodeProgressRef.current;
        for (let i = 0; i < currentRig.explodableParts.length; i++) {
          const item = currentRig.explodableParts[i];
          _tmpVec.copy(item.restPos).addScaledVector(item.offset, ex);
          item.object.position.copy(_tmpVec);
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      disposeRig(currentRig);
      for (const d of extraDisposables) {
        d.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
      webglHandlesRef.current = null;
    };
  }, []);

  // Rebuild procedural rig when structural parameters change without unmounting WebGL canvas
  useEffect(() => {
    const handles = webglHandlesRef.current;
    if (!handles) return;
    handles.rebuildRig(params);
  }, [params.rigId, params.finish, params.accentHex, params.titleText]);

  // Update studio lighting mood immediately
  useEffect(() => {
    webglHandlesRef.current?.applyMood(params.mood);
  }, [params.mood]);

  const selectCameraPreset = (preset: ThreeCameraPreset) => {
    updateParam('cameraPreset', preset);
    cameraTransitionRef.current = { active: true, preset };
  };

  const handleCaptureStill = async () => {
    const handles = webglHandlesRef.current;
    if (!handles || !onBakeStill) return;
    setBaking('still');
    setBakeNotice(null);
    try {
      // Explicit synchronous draw immediately before toBlob per Three.js drawing buffer spec
      handles.renderer.render(handles.scene, handles.camera);
      const blob = await new Promise<Blob | null>((resolve) =>
        handles.renderer.domElement.toBlob((b) => resolve(b), 'image/png'),
      );
      if (!blob) throw new Error('Unable to capture 3D frame');
      await onBakeStill(blob, `3d-${params.rigId}-${Date.now()}.png`);
      setBakeNotice('3D still baked & added to timeline.');
    } catch (err) {
      setBakeNotice(err instanceof Error ? err.message : '3D still bake failed');
    } finally {
      setBaking(null);
    }
  };

  const handleRecordVideo = async () => {
    const handles = webglHandlesRef.current;
    if (!handles || !onBakeVideo) return;
    const canvas = handles.renderer.domElement;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      setBakeNotice('Real-time 3D video capture is unavailable in this browser.');
      return;
    }

    setBaking('video');
    setBakeNotice('Recording 3.5s 3D pass...');
    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 });
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const recordedBlob = await new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error('3D MediaRecorder capture failed'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
        recorder.start(100);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 3500);
      });

      await onBakeVideo(recordedBlob, `3d-${params.rigId}-motion-${Date.now()}.webm`);
      setBakeNotice('3D motion clip baked & added to timeline.');
    } catch (err) {
      setBakeNotice(err instanceof Error ? err.message : '3D motion capture failed');
    } finally {
      setBaking(null);
    }
  };

  return (
    <div className={`relative w-full overflow-hidden rounded-xl border border-white/10 bg-[#0B101B] ${compact ? 'h-[410px] sm:h-[440px]' : 'h-[520px] sm:h-[580px]'}`}>
      {/* Isolated empty WebGL mount container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Top-Left Minimal Static Spec Header */}
      <div className="absolute top-3 left-3 pointer-events-none flex items-center gap-2 bg-[#0B101B]/90 border border-white/15 rounded-lg px-3 py-1.5">
        <span className="text-[11px] font-semibold text-slate-100">
          {THREE_RIG_PRESETS.find((r) => r.id === params.rigId)?.label}
        </span>
        <span className="text-[11px] font-mono text-sky-300 tabular-nums">WebGL PBR · Drag to Orbit</span>
      </div>

      {/* Top-Right Timeline Bake Actions (when wired inside a project) */}
      {(onBakeStill || onBakeVideo) && (
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          {onBakeStill && (
            <button
              type="button"
              disabled={baking !== null}
              onClick={() => void handleCaptureStill()}
              className="px-2.5 py-1.5 rounded-lg bg-[#0B101B]/90 hover:bg-[#131C30] border border-white/15 text-[11px] font-medium text-slate-100 flex items-center gap-1.5 disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5 text-sky-400" />
              <span>{baking === 'still' ? 'Baking...' : 'Bake Still'}</span>
            </button>
          )}
          {onBakeVideo && (
            <button
              type="button"
              disabled={baking !== null}
              onClick={() => void handleRecordVideo()}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Video className="w-3.5 h-3.5" />
              <span>{baking === 'video' ? 'Recording 3.5s...' : 'Bake 3D Clip'}</span>
            </button>
          )}
        </div>
      )}

      {bakeNotice && (
        <div className="absolute top-13 right-3 bg-[#0B101B]/95 border border-sky-400/35 rounded-lg px-3 py-1.5 text-[11px] text-sky-200">
          {bakeNotice}
        </div>
      )}

      {/* Collapsible Bottom Cinema Control Dock (Zero Center Viewport Occlusion, Zero backdrop-filter) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[min(780px,95%)] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="pointer-events-auto mb-1.5 px-3 py-1 rounded-t-lg bg-[#0B101B]/95 border border-white/15 text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1"
        >
          {dockCollapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          <span>{dockCollapsed ? 'Show 3D Controls (H)' : 'Hide Controls (H)'}</span>
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full rounded-xl bg-[#0B101B]/95 border border-white/15 p-2.5 shadow-2xl space-y-2">
            {/* Compact Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setDockTab('scene')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap flex items-center gap-1 ${
                    dockTab === 'scene' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Layers className="w-3 h-3 shrink-0" /> Scene
                </button>
                <button
                  type="button"
                  onClick={() => setDockTab('style')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap flex items-center gap-1 ${
                    dockTab === 'style' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Palette className="w-3 h-3 shrink-0" /> Style &amp; Mood
                </button>
                <button
                  type="button"
                  onClick={() => setDockTab('camera')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap flex items-center gap-1 ${
                    dockTab === 'camera' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3 shrink-0" /> Camera
                </button>
              </div>

              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={params.autoOrbit}
                    onChange={(e) => updateParam('autoOrbit', e.target.checked)}
                    className="accent-sky-400"
                  />
                  <span>Auto-Orbit</span>
                </label>
              </div>
            </div>

            {dockTab === 'scene' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {THREE_RIG_PRESETS.map((rig) => (
                  <button
                    key={rig.id}
                    type="button"
                    onClick={() => updateParam('rigId', rig.id)}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      params.rigId === rig.id
                        ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                        : 'bg-[#101726] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <p className="text-[11px] font-semibold truncate">{rig.label}</p>
                    <p className="text-[10px] text-slate-400 truncate mt-0.5">{rig.subtitle}</p>
                  </button>
                ))}
              </div>
            )}

            {dockTab === 'style' && (
              <div className="grid sm:grid-cols-3 gap-3 items-center">
                <div>
                  <span className="text-[10px] text-slate-400 block mb-1">PBR Finish</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {THREE_FINISH_SWATCHES.map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => updateParam('finish', sw.id as ThreeMaterialFinish)}
                        className={`px-2 py-1 rounded text-[11px] border flex items-center gap-1.5 ${
                          params.finish === sw.id
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#101726] border-white/10 text-slate-300'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-sm border border-white/30 shrink-0"
                          style={{ backgroundColor: sw.hex }}
                        />
                        <span>{sw.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 block mb-1">Studio Lighting</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {THREE_MOOD_PRESETS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateParam('mood', m.id)}
                        className={`px-2 py-1 rounded text-[11px] border ${
                          params.mood === m.id
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#101726] border-white/10 text-slate-300'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex-1 block">
                    <span className="text-[10px] text-slate-400 block mb-1">3D Title Plate</span>
                    <input
                      type="text"
                      value={params.titleText}
                      onChange={(e) => updateParam('titleText', e.target.value)}
                      className="w-full px-2 py-1 rounded bg-[#070B12] border border-white/15 text-xs text-slate-100"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-400 block mb-1">Accent</span>
                    <input
                      type="color"
                      value={params.accentHex}
                      onChange={(e) => updateParam('accentHex', e.target.value)}
                      className="w-8 h-7 rounded bg-[#070B12] border border-white/15"
                    />
                  </label>
                </div>
              </div>
            )}

            {dockTab === 'camera' && (
              <div className="grid sm:grid-cols-3 gap-3 items-center">
                <div>
                  <span className="text-[10px] text-slate-400 block mb-1">Camera Angle</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(Object.keys(THREE_CAMERA_PRESETS) as ThreeCameraPreset[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => selectCameraPreset(key)}
                        className={`px-2 py-1 rounded text-[11px] border ${
                          params.cameraPreset === key
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#101726] border-white/10 text-slate-300'
                        }`}
                      >
                        {THREE_CAMERA_PRESETS[key].label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block">
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono tabular-nums mb-1">
                    <span>Explode Assembly</span>
                    <span className="text-sky-300">{Math.round(params.explode * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={params.explode}
                    onChange={(e) => updateParam('explode', Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono tabular-nums mb-1">
                    <span>Animation Speed</span>
                    <span className="text-sky-300">{params.speed.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.5}
                    step={0.1}
                    value={params.speed}
                    onChange={(e) => updateParam('speed', Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

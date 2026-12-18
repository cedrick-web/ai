import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import {
  Box,
  Camera,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  KeyRound,
  Layers,
  Maximize2,
  Minimize2,
  MousePointer,
  Move,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Scale,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Video,
  Wand2,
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
import {
  evaluateCameraRigPose,
  evaluateThreeKeyframes,
  removeThreeKeyframe,
  upsertThreeKeyframe,
  type CameraRigPath,
} from '../lib/threeKeyframes';
import {
  buildClientBlenderScript,
  buildCustomPropGroup,
  CGI_SCENE_TEMPLATES,
  CGI_VFX_POST_PRESETS,
  ChromaticVignetteShader,
  CUSTOM_PROP_CATALOG,
  exportStudioSceneToGlb,
  type BuiltCustomPropResult,
  type CgiSceneTemplate,
  type CgiVfxPostPreset,
  type CustomPropKind,
  type StudioSceneObjectSpec,
} from '../lib/threePostFx';
import {
  AI_3D_QUICK_PROMPTS,
  PRIMITIVE_CATALOG,
  snapObjectToGroundY,
  synthesizeProcedural3DBlueprint,
  type BlenderEngineId,
  type PrimitiveKind,
} from '../lib/threeBuilder';
import {
  buildGpuParticleSystem,
  DEFAULT_GPU_PARTICLE_CONFIG,
  GPU_PARTICLE_PRESETS,
  type BuiltGpuParticleResult,
  type GpuParticleConfig,
} from '../lib/threeParticles';
import { api } from '../lib/api';
import { ThreeObjectInspector } from './ThreeObjectInspector';
import type { BrandKitProfile } from '../lib/workflows';

const TOTAL_STUDIO_FRAMES = 180;
const STUDIO_FPS = 30;
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

export type GizmoMode = 'orbit' | 'translate' | 'rotate' | 'scale';

export interface BlenderQueuePayload {
  templateId: ThreeRigId;
  titleText: string;
  width: number;
  height: number;
  frameCount: number;
  samples: number;
  primaryColorHex: string;
  cameraOrbitDegrees: number;
  finish: ThreeMaterialFinish;
  bloomStrength: number;
  renderEngine?: BlenderEngineId;
  transparentFilm?: boolean;
  objects?: StudioSceneObjectSpec[];
}

export interface ThreeStudioWorkbenchProps {
  initialTitle?: string;
  initialRig?: ThreeRigId;
  initialAccentHex?: string;
  brandKit?: BrandKitProfile;
  autoSyncBrandKit?: boolean;
  compactModal?: boolean;
  onBakeStill?: (blob: Blob, filename: string) => Promise<void>;
  onBakeVideo?: (blob: Blob, filename: string) => Promise<void>;
  onQueueBlender?: (payload: BlenderQueuePayload) => Promise<{ scriptPreview: string }>;
}

interface LightingVfxSettings {
  mood: ThreeLightingMood;
  keyIntensity: number;
  keyAzimuthDeg: number;
  rimColorHex: string;
  rimIntensity: number;
  envIntensity: number;
  fogDensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  chromaticAberration: number;
  vignette: number;
  grain: number;
  scanlines: number;
  glitch: number;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatStudioTime(frame: number): string {
  const sec = Math.floor(frame / STUDIO_FPS);
  const rem = Math.round(frame % STUDIO_FPS);
  return `${String(sec).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function ThreeStudioWorkbench({
  initialTitle = 'AI VIDEO STUDIO',
  initialRig = 'studio_turntable',
  initialAccentHex = '#38BDF8',
  brandKit,
  autoSyncBrandKit = false,
  compactModal = false,
  onBakeStill,
  onBakeVideo,
  onQueueBlender,
}: ThreeStudioWorkbenchProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [rigParams, setRigParams] = useState<ThreeSceneParams>({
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

  const [vfx, setVfx] = useState<LightingVfxSettings>({
    mood: 'studio',
    keyIntensity: 2.3,
    keyAzimuthDeg: 42,
    rimColorHex: brandKit?.accentHex || initialAccentHex,
    rimIntensity: 1.45,
    envIntensity: 1.0,
    fogDensity: 0.04,
    bloomStrength: 0.42,
    bloomThreshold: 0.78,
    chromaticAberration: 0.0018,
    vignette: 0.28,
    grain: 0.02,
    scanlines: 0,
    glitch: 0,
  });

  const [objects, setObjects] = useState<StudioSceneObjectSpec[]>([
    {
      id: 'hero_rig',
      name: 'Hero Procedural Rig',
      kind: 'hero_rig',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      colorHex: initialAccentHex,
      metalness: 0.9,
      roughness: 0.2,
      emissiveIntensity: 0.85,
      wireframe: false,
      shaderMode: 'pbr',
      visible: true,
      keyframes: [],
    },
  ]);

  const [selectedId, setSelectedId] = useState<string>('hero_rig');
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('orbit');
  const [inspectorTab, setInspectorTab] = useState<'object' | 'vfx' | 'blender'>('object');
  const [zenMode, setZenMode] = useState(false);

  // Keyframe Timeline & Camera Rig Path
  const [currentFrame, setCurrentFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cameraRigPath, setCameraRigPath] = useState<CameraRigPath>('manual');

  // Blender export controls
  const [blenderEngine, setBlenderEngine] = useState<BlenderEngineId>('CYCLES');
  const [blenderTransparent, setBlenderTransparent] = useState(true);
  const [blenderRes, setBlenderRes] = useState<'1280x720' | '1920x1080'>('1280x720');
  const [blenderSamples, setBlenderSamples] = useState<16 | 32 | 64>(32);
  const [blenderOrbitDeg, setBlenderOrbitDeg] = useState(60);
  const [blenderQueueBusy, setBlenderQueueBusy] = useState(false);

  // AI 3D & Object Creator Controls
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [createTab, setCreateTab] = useState<'primitives' | 'props' | 'rigs'>('primitives');
  const importedModelMapRef = useRef<Map<string, THREE.Group>>(new Map());
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [busyAction, setBusyAction] = useState<'still' | 'video' | 'glb' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const brandSyncedRef = useRef<string>('');

  const applyBrandKitTo3D = useCallback(
    (silent = false) => {
      if (!brandKit) return;
      const targetTitle = brandKit.brandName || initialTitle;
      const primary = brandKit.primaryHex || '#38BDF8';
      const rim = brandKit.accentHex || primary;
      setRigParams((prev) => ({
        ...prev,
        titleText: targetTitle,
        accentHex: primary,
      }));
      setVfx((prev) => ({
        ...prev,
        rimColorHex: rim,
      }));
      setObjects((prev) =>
        prev.map((obj) => (obj.id === 'hero_rig' ? { ...obj, colorHex: primary } : obj)),
      );
      if (!silent) {
        setNotice(`Synced 3D stage title & materials with Brand Kit (${targetTitle} · ${primary} / ${rim}).`);
      }
    },
    [brandKit, initialTitle],
  );

  useEffect(() => {
    if (!autoSyncBrandKit || !brandKit) return;
    const sig = `${brandKit.brandName}|${brandKit.primaryHex}|${brandKit.accentHex}`;
    if (brandSyncedRef.current === sig) return;
    brandSyncedRef.current = sig;
    applyBrandKitTo3D(true);
  }, [autoSyncBrandKit, brandKit, applyBrandKitTo3D]);

  const selectedObject = useMemo(
    () => objects.find((o) => o.id === selectedId) ?? objects[0],
    [objects, selectedId],
  );

  const generatedBlenderScript = useMemo(() => {
    const [w, h] = blenderRes === '1920x1080' ? [1920, 1080] : [1280, 720];
    return buildClientBlenderScript({
      templateId: rigParams.rigId,
      titleText: rigParams.titleText,
      width: w,
      height: h,
      frameCount: TOTAL_STUDIO_FRAMES,
      samples: blenderSamples,
      primaryColorHex: rigParams.accentHex,
      cameraOrbitDegrees: blenderOrbitDeg,
      finish: rigParams.finish,
      bloomStrength: vfx.bloomStrength,
      renderEngine: blenderEngine,
      transparentFilm: blenderTransparent,
      objects,
    });
  }, [
    rigParams,
    vfx.bloomStrength,
    blenderRes,
    blenderSamples,
    blenderOrbitDeg,
    blenderEngine,
    blenderTransparent,
    objects,
  ]);

  // Mutable refs accessed cleanly in Three.js animation loop without re-creating canvas
  const rigParamsRef = useRef(rigParams);
  rigParamsRef.current = rigParams;
  const vfxRef = useRef(vfx);
  vfxRef.current = vfx;
  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const gizmoModeRef = useRef(gizmoMode);
  gizmoModeRef.current = gizmoMode;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const frameRef = useRef(currentFrame);
  frameRef.current = currentFrame;
  const cameraRigPathRef = useRef(cameraRigPath);
  cameraRigPathRef.current = cameraRigPath;
  const cameraTransitionRef = useRef<{ active: boolean; preset: ThreeCameraPreset }>({
    active: true,
    preset: 'hero',
  });
  const explodeProgressRef = useRef(0);
  const isDraggingGizmoRef = useRef(false);
  const shaderTimeRef = useRef(0.8);

  const handlesRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    orbitControls: OrbitControls;
    transformControls: TransformControls;
    composer: EffectComposer | null;
    bloomPass: UnrealBloomPass | null;
    chromaPass: ShaderPass | null;
    heroWrapper: THREE.Group;
    rigResult: ThreeRigBuildResult | null;
    propInstances: Map<string, BuiltCustomPropResult>;
    particleInstances: Map<string, BuiltGpuParticleResult>;
    keyLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    rimLight: THREE.DirectionalLight;
    floorMat: THREE.MeshStandardMaterial;
    isSoftwareGl: boolean;
    renderCurrentFrame: () => void;
    rebuildHeroRig: (next: ThreeSceneParams) => void;
    syncCustomProps: (specs: StudioSceneObjectSpec[]) => void;
  } | null>(null);

  const notify = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  // Keyboard shortcuts: G (Translate), R (Rotate), S (Scale), Esc (Orbit/Select), H (Zen Mode), Space (Play/Pause), Shift+D (Duplicate), Delete (Remove)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === 'd') {
        const curId = selectedIdRef.current;
        const source = objectsRef.current.find((o) => o.id === curId);
        if (source && source.kind !== 'hero_rig') {
          e.preventDefault();
          const copyId = `${source.kind}-${Date.now().toString(36)}`;
          const clone: StudioSceneObjectSpec = {
            ...source,
            id: copyId,
            name: `${source.name} Copy`,
            position: {
              x: Number((source.position.x + 0.65).toFixed(2)),
              y: source.position.y,
              z: Number((source.position.z + 0.45).toFixed(2)),
            },
            keyframes: [],
            particleConfig: source.particleConfig ? { ...source.particleConfig } : undefined,
            aiBlueprint: source.aiBlueprint
              ? { ...source.aiBlueprint, parts: source.aiBlueprint.parts.map((p) => ({ ...p })) }
              : undefined,
          };
          setObjects((prev) => [...prev, clone]);
          setSelectedId(copyId);
          setNotice(`Duplicated ${source.name}.`);
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const curId = selectedIdRef.current;
        if (curId && curId !== 'hero_rig') {
          e.preventDefault();
          setObjects((prev) => prev.filter((o) => o.id !== curId));
          setSelectedId('hero_rig');
          setNotice('Removed selected object.');
        }
        return;
      }
      if (e.shiftKey) return;
      if (k === 'g') {
        e.preventDefault();
        setGizmoMode('translate');
      } else if (k === 'r') {
        e.preventDefault();
        setGizmoMode('rotate');
      } else if (k === 's') {
        e.preventDefault();
        setGizmoMode('scale');
      } else if (e.key === 'Escape') {
        setGizmoMode('orbit');
      } else if (k === 'h') {
        e.preventDefault();
        setZenMode((z) => !z);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Sync WebGL stage once inside empty mountRef
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);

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
    const initMood = THREE_MOOD_PRESETS[0];
    scene.background = new THREE.Color(initMood.bgHex);
    scene.fog = new THREE.FogExp2(initMood.bgHex, initMood.fogDensity);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    camera.position.set(...THREE_CAMERA_PRESETS.hero.pos);

    const orbitControls = new OrbitControls(camera, renderer.domElement);
    orbitControls.target.set(...THREE_CAMERA_PRESETS.hero.target);
    orbitControls.enableDamping = !isSoftwareGl;
    orbitControls.dampingFactor = 0.06;
    orbitControls.minDistance = 1.5;
    orbitControls.maxDistance = 14;
    orbitControls.maxPolarAngle = Math.PI * 0.495;

    const onOrbitStart = () => {
      cameraTransitionRef.current.active = false;
    };
    orbitControls.addEventListener('start', onOrbitStart);

    // TransformControls Gizmo (Three r187 uses getHelper() Object3D)
    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setSize(0.85);
    const gizmoHelper = transformControls.getHelper();
    scene.add(gizmoHelper);

    transformControls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean(event.value);
      isDraggingGizmoRef.current = dragging;
      orbitControls.enabled = !dragging;
    });

    transformControls.addEventListener('objectChange', () => {
      const obj = transformControls.object;
      if (!obj) return;
      const targetId = obj.userData.studioObjectId as string | undefined;
      if (!targetId) return;
      const nextPos = {
        x: Number(obj.position.x.toFixed(2)),
        y: Number(obj.position.y.toFixed(2)),
        z: Number(obj.position.z.toFixed(2)),
      };
      const nextRot = {
        x: Number(obj.rotation.x.toFixed(3)),
        y: Number(obj.rotation.y.toFixed(3)),
        z: Number(obj.rotation.z.toFixed(3)),
      };
      const nextScale = Number(Math.max(0.15, Math.min(4, obj.scale.x)).toFixed(2));
      setObjects((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? { ...item, position: nextPos, rotation: nextRot, scale: nextScale }
            : item,
        ),
      );
    });

    // Studio PMREM reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = vfxRef.current.envIntensity;
    pmrem.dispose();

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(initMood.skyColor, initMood.groundColor, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initMood.keyColor, vfxRef.current.keyIntensity);
    keyLight.position.set(4.5, 6.5, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4.2;
    keyLight.shadow.camera.right = 4.2;
    keyLight.shadow.camera.top = 4.2;
    keyLight.shadow.camera.bottom = -4.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(vfxRef.current.rimColorHex, vfxRef.current.rimIntensity);
    rimLight.position.set(-4.2, 3.2, -3.6);
    scene.add(rimLight);

    const extraDisposables: Array<{ dispose: () => void }> = [envTarget];
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softboxA = new THREE.RectAreaLight(0xffffff, 2.0, 3.4, 1.6);
      softboxA.position.set(-3.4, 2.8, 2.2);
      softboxA.lookAt(0, 0.9, 0);
      scene.add(softboxA);
    }

    // Ground Stage Floor + Polar Reference Grid
    const floorGeo = new THREE.CircleGeometry(30, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: initMood.bgHex,
      roughness: 0.9,
      metalness: 0.12,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    extraDisposables.push(floorGeo, floorMat);

    const gridHelper = new THREE.PolarGridHelper(5.2, 12, 6, 48, 0x334155, 0x1e293b);
    gridHelper.position.y = 0.002;
    scene.add(gridHelper);
    extraDisposables.push(gridHelper);

    // Outer movable wrapper for Hero Rig (separates user transforms/keyframes from internal spin)
    const heroWrapper = new THREE.Group();
    heroWrapper.name = 'Hero Procedural Rig';
    heroWrapper.userData.studioObjectId = 'hero_rig';
    scene.add(heroWrapper);

    const propInstances = new Map<string, BuiltCustomPropResult>();
    const particleInstances = new Map<string, BuiltGpuParticleResult>();

    // Post-processing Composer (Hardware WebGL only)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let chromaPass: ShaderPass | null = null;

    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      composer.setSize(width, height);

      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        vfxRef.current.bloomStrength,
        0.48,
        vfxRef.current.bloomThreshold,
      );
      composer.addPass(bloomPass);

      chromaPass = new ShaderPass(ChromaticVignetteShader);
      chromaPass.uniforms.uAberration.value = vfxRef.current.chromaticAberration;
      chromaPass.uniforms.uVignette.value = vfxRef.current.vignette;
      chromaPass.uniforms.uGrain.value = vfxRef.current.grain;
      chromaPass.uniforms.uScanlines.value = vfxRef.current.scanlines;
      chromaPass.uniforms.uGlitch.value = vfxRef.current.glitch;
      composer.addPass(chromaPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);
    }

    const renderCurrentFrame = () => {
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    let currentRig: ThreeRigBuildResult | null = null;
    const disposeHeroRig = (rig: ThreeRigBuildResult | null) => {
      if (!rig) return;
      heroWrapper.remove(rig.root);
      for (const d of rig.disposables) d.dispose();
    };

    const rebuildHeroRig = (next: ThreeSceneParams) => {
      disposeHeroRig(currentRig);
      currentRig = buildProceduralThreeRig(next, renderer, isSoftwareGl);
      currentRig.root.traverse((child) => {
        child.userData.studioObjectId = 'hero_rig';
      });
      heroWrapper.add(currentRig.root);
      if (handlesRef.current) {
        handlesRef.current.rigResult = currentRig;
      }
    };

    // Track structural signatures of custom props & GPU particles so transforms do NOT rebuild buffers
    const propSignatures = new Map<string, string>();
    const syncCustomProps = (specs: StudioSceneObjectSpec[]) => {
      const propSpecs = specs.filter((s) => s.kind !== 'hero_rig' && s.kind !== 'gpu_particles');
      const particleSpecs = specs.filter((s) => s.kind === 'gpu_particles');
      const activePropIds = new Set(propSpecs.map((s) => s.id));
      const activeParticleIds = new Set(particleSpecs.map((s) => s.id));

      // Remove deleted props
      for (const [id, built] of propInstances.entries()) {
        if (!activePropIds.has(id)) {
          if (transformControls.object === built.group) {
            transformControls.detach();
          }
          scene.remove(built.group);
          for (const d of built.disposables) d.dispose();
          propInstances.delete(id);
          propSignatures.delete(id);
        }
      }

      // Remove deleted GPU particle nodes
      for (const [id, built] of particleInstances.entries()) {
        if (!activeParticleIds.has(id)) {
          if (transformControls.object === built.group) {
            transformControls.detach();
          }
          scene.remove(built.group);
          for (const d of built.disposables) d.dispose();
          particleInstances.delete(id);
          propSignatures.delete(id);
        }
      }

      // Create or update custom props, primitives, AI assemblies, lights, and imported models
      for (const spec of propSpecs) {
        const aiSig = spec.aiBlueprint ? `${spec.aiBlueprint.name}:${spec.aiBlueprint.parts.length}` : '';
        const sig = `${spec.kind}|${spec.colorHex}|${spec.metalness}|${spec.roughness}|${spec.emissiveIntensity}|${spec.wireframe}|${spec.shaderMode}|${spec.surfaceTexture ?? 'solid'}|${Boolean(spec.flatShading)}|${Boolean(spec.mirrorX)}|${spec.arrayMode ?? 'none'}|${spec.arrayCount ?? 1}|${spec.arraySpacing ?? 1}|${spec.customText ?? ''}|${spec.importedModelKey ?? ''}|${aiSig}`;
        const existing = propInstances.get(spec.id);
        const prevSig = propSignatures.get(spec.id);

        if (!existing || prevSig !== sig) {
          if (existing) {
            if (transformControls.object === existing.group) {
              transformControls.detach();
            }
            scene.remove(existing.group);
            for (const d of existing.disposables) d.dispose();
          }
          let built: BuiltCustomPropResult;
          if (spec.kind === 'imported_model' && spec.importedModelKey) {
            const templateGroup = importedModelMapRef.current.get(spec.importedModelKey);
            const clonedGroup = templateGroup ? templateGroup.clone(true) : new THREE.Group();
            clonedGroup.name = spec.name;
            clonedGroup.userData.studioObjectId = spec.id;
            clonedGroup.traverse((child) => {
              child.userData.studioObjectId = spec.id;
              if (child instanceof THREE.Mesh) {
                child.castShadow = true;
                child.receiveShadow = true;
              }
            });
            clonedGroup.visible = spec.visible;
            clonedGroup.position.set(spec.position.x, spec.position.y, spec.position.z);
            clonedGroup.rotation.set(spec.rotation.x, spec.rotation.y, spec.rotation.z);
            clonedGroup.scale.setScalar(spec.scale);
            built = {
              group: clonedGroup,
              material: new THREE.MeshStandardMaterial(),
              shaderMaterials: [],
              disposables: [],
            };
          } else {
            built = buildCustomPropGroup(spec, isSoftwareGl);
          }
          scene.add(built.group);
          propInstances.set(spec.id, built);
          propSignatures.set(spec.id, sig);
        } else if (!isDraggingGizmoRef.current) {
          existing.group.visible = spec.visible;
          existing.group.position.set(spec.position.x, spec.position.y, spec.position.z);
          existing.group.rotation.set(spec.rotation.x, spec.rotation.y, spec.rotation.z);
          existing.group.scale.setScalar(spec.scale);
        }
      }

      // Create or update GPU particle systems (only rebuild geometry when particle count changes)
      for (const spec of particleSpecs) {
        const pCfg = spec.particleConfig ?? DEFAULT_GPU_PARTICLE_CONFIG;
        const sig = `particle|${pCfg.count}`;
        const existing = particleInstances.get(spec.id);
        const prevSig = propSignatures.get(spec.id);

        if (!existing || prevSig !== sig) {
          if (existing) {
            if (transformControls.object === existing.group) {
              transformControls.detach();
            }
            scene.remove(existing.group);
            for (const d of existing.disposables) d.dispose();
          }
          const built = buildGpuParticleSystem(pCfg, spec.id);
          built.updateUniforms(pCfg, shaderTimeRef.current);
          built.group.visible = spec.visible;
          built.group.position.set(spec.position.x, spec.position.y, spec.position.z);
          built.group.rotation.set(spec.rotation.x, spec.rotation.y, spec.rotation.z);
          built.group.scale.setScalar(spec.scale);
          scene.add(built.group);
          particleInstances.set(spec.id, built);
          propSignatures.set(spec.id, sig);
        } else {
          existing.updateUniforms(pCfg, shaderTimeRef.current);
          if (!isDraggingGizmoRef.current) {
            existing.group.visible = spec.visible;
            existing.group.position.set(spec.position.x, spec.position.y, spec.position.z);
            existing.group.rotation.set(spec.rotation.x, spec.rotation.y, spec.rotation.z);
            existing.group.scale.setScalar(spec.scale);
          }
        }
      }
    };

    rebuildHeroRig(rigParamsRef.current);
    syncCustomProps(objectsRef.current);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    handlesRef.current = {
      renderer,
      scene,
      camera,
      orbitControls,
      transformControls,
      composer,
      bloomPass,
      chromaPass,
      heroWrapper,
      rigResult: currentRig,
      propInstances,
      particleInstances,
      keyLight,
      hemiLight,
      rimLight,
      floorMat,
      isSoftwareGl,
      renderCurrentFrame,
      rebuildHeroRig,
      syncCustomProps,
    };

    // Raycaster click-to-select on viewport pointerdown/up (skip drags)
    const raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = 0.28;
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isDraggingGizmoRef.current) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const pickTargets: THREE.Object3D[] = [heroWrapper];
      for (const built of propInstances.values()) {
        if (built.group.visible) pickTargets.push(built.group);
      }
      for (const built of particleInstances.values()) {
        if (built.group.visible) pickTargets.push(built.group);
      }
      const hits = raycaster.intersectObjects(pickTargets, true);
      if (hits.length > 0) {
        let cur: THREE.Object3D | null = hits[0].object;
        while (cur && !cur.userData.studioObjectId) {
          cur = cur.parent;
        }
        const hitId = cur?.userData.studioObjectId as string | undefined;
        if (hitId) {
          setSelectedId(hitId);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver keeps viewport + composer crisp
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.round(entry.contentRect.width), 240);
        const h = Math.max(Math.round(entry.contentRect.height), 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        composer?.setSize(w, h);
        bloomPass?.resolution.set(w, h);
      }
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsedShaderTime = shaderTimeRef.current;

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
      elapsedShaderTime += dt;
      shaderTimeRef.current = elapsedShaderTime;

      const p = rigParamsRef.current;

      // Advance keyframe timeline during playback
      let activeFrame = frameRef.current;
      if (playingRef.current) {
        activeFrame = (activeFrame + dt * STUDIO_FPS) % TOTAL_STUDIO_FRAMES;
        frameRef.current = activeFrame;
        setCurrentFrame(Math.round(activeFrame));
      }

      // Evaluate Keyframes when playing OR when an object has keyframes and isn't being dragged
      const currentSpecs = objectsRef.current;
      if (!isDraggingGizmoRef.current) {
        for (const spec of currentSpecs) {
          if (spec.keyframes.length === 0) continue;
          const pose = evaluateThreeKeyframes(spec.keyframes, activeFrame, {
            position: spec.position,
            rotation: spec.rotation,
            scale: spec.scale,
          });
          if (spec.id === 'hero_rig') {
            heroWrapper.position.set(pose.position.x, pose.position.y, pose.position.z);
            heroWrapper.rotation.set(pose.rotation.x, pose.rotation.y, pose.rotation.z);
            heroWrapper.scale.setScalar(pose.scale);
          } else {
            const propTarget = propInstances.get(spec.id) ?? particleInstances.get(spec.id);
            if (propTarget) {
              propTarget.group.position.set(pose.position.x, pose.position.y, pose.position.z);
              propTarget.group.rotation.set(pose.rotation.x, pose.rotation.y, pose.rotation.z);
              propTarget.group.scale.setScalar(pose.scale);
            }
          }
        }
      }

      // Update GLSL shader uniforms (Custom Props + GPU Particle Systems + Compositor Time)
      for (const built of propInstances.values()) {
        for (const sm of built.shaderMaterials) {
          if (sm.uniforms.uTime) sm.uniforms.uTime.value = elapsedShaderTime;
        }
      }
      for (const [id, built] of particleInstances.entries()) {
        const spec = currentSpecs.find((s) => s.id === id);
        built.updateUniforms(spec?.particleConfig ?? DEFAULT_GPU_PARTICLE_CONFIG, elapsedShaderTime);
      }
      if (chromaPass?.uniforms.uTime) {
        chromaPass.uniforms.uTime.value = elapsedShaderTime;
      }

      // Camera Rig Path vs Camera Preset
      const pathPose = evaluateCameraRigPose(
        cameraRigPathRef.current,
        activeFrame,
        TOTAL_STUDIO_FRAMES,
      );
      if (pathPose) {
        cameraTransitionRef.current.active = false;
        camera.position.set(pathPose.pos[0], pathPose.pos[1], pathPose.pos[2]);
        orbitControls.target.set(pathPose.target[0], pathPose.target[1], pathPose.target[2]);
      } else if (cameraTransitionRef.current.active) {
        const preset = THREE_CAMERA_PRESETS[cameraTransitionRef.current.preset];
        _camGoal.set(preset.pos[0], preset.pos[1], preset.pos[2]);
        _targetGoal.set(preset.target[0], preset.target[1], preset.target[2]);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 5.5, dt);
        orbitControls.target.x = THREE.MathUtils.damp(orbitControls.target.x, _targetGoal.x, 6.5, dt);
        orbitControls.target.y = THREE.MathUtils.damp(orbitControls.target.y, _targetGoal.y, 6.5, dt);
        orbitControls.target.z = THREE.MathUtils.damp(orbitControls.target.z, _targetGoal.z, 6.5, dt);
        if (camera.position.distanceTo(_camGoal) < 0.025) {
          cameraTransitionRef.current.active = false;
        }
      }

      // Procedural Hero Rig rotation + exploded assembly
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
        for (let i = 0; i < currentRig.animatedParts.length; i++) {
          const part = currentRig.animatedParts[i];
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

      orbitControls.update();
      renderCurrentFrame();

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
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      orbitControls.removeEventListener('start', onOrbitStart);
      orbitControls.dispose();
      transformControls.detach();
      scene.remove(gizmoHelper);
      transformControls.dispose();
      disposeHeroRig(currentRig);
      for (const built of propInstances.values()) {
        scene.remove(built.group);
        for (const d of built.disposables) d.dispose();
      }
      propInstances.clear();
      for (const built of particleInstances.values()) {
        scene.remove(built.group);
        for (const d of built.disposables) d.dispose();
      }
      particleInstances.clear();
      composer?.dispose();
      for (const d of extraDisposables) d.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
      handlesRef.current = null;
    };
  }, []);

  // Rebuild hero rig when structural rig parameters change
  useEffect(() => {
    handlesRef.current?.rebuildHeroRig(rigParams);
  }, [rigParams.rigId, rigParams.finish, rigParams.accentHex, rigParams.titleText]);

  // Sync hero wrapper visibility/transforms & custom prop meshes
  useEffect(() => {
    const h = handlesRef.current;
    if (!h) return;
    h.syncCustomProps(objects);
    const heroSpec = objects.find((o) => o.id === 'hero_rig');
    if (heroSpec) {
      h.heroWrapper.visible = heroSpec.visible;
      if (!isDraggingGizmoRef.current && heroSpec.keyframes.length === 0) {
        h.heroWrapper.position.set(heroSpec.position.x, heroSpec.position.y, heroSpec.position.z);
        h.heroWrapper.rotation.set(heroSpec.rotation.x, heroSpec.rotation.y, heroSpec.rotation.z);
        h.heroWrapper.scale.setScalar(heroSpec.scale);
      }
    }
    h.renderCurrentFrame();
  }, [objects]);

  // Sync TransformControls attachment + mode
  useEffect(() => {
    const h = handlesRef.current;
    if (!h) return;
    if (gizmoMode === 'orbit') {
      h.transformControls.detach();
      return;
    }
    h.transformControls.setMode(gizmoMode);
    if (selectedId === 'hero_rig') {
      if (h.heroWrapper.visible) {
        h.transformControls.attach(h.heroWrapper);
      } else {
        h.transformControls.detach();
      }
    } else {
      const built = h.propInstances.get(selectedId) ?? h.particleInstances.get(selectedId);
      if (built && built.group.visible) {
        h.transformControls.attach(built.group);
      } else {
        h.transformControls.detach();
      }
    }
  }, [gizmoMode, selectedId, objects]);

  // Sync lighting & post-FX settings live
  useEffect(() => {
    const h = handlesRef.current;
    if (!h) return;
    const moodPreset = THREE_MOOD_PRESETS.find((m) => m.id === vfx.mood) || THREE_MOOD_PRESETS[0];
    (h.scene.background as THREE.Color).setHex(moodPreset.bgHex);
    if (h.scene.fog instanceof THREE.FogExp2) {
      h.scene.fog.color.setHex(moodPreset.bgHex);
      h.scene.fog.density = vfx.fogDensity;
    }
    h.floorMat.color.setHex(moodPreset.bgHex);
    h.hemiLight.color.setHex(moodPreset.skyColor);
    h.hemiLight.groundColor.setHex(moodPreset.groundColor);

    h.keyLight.color.setHex(moodPreset.keyColor);
    h.keyLight.intensity = vfx.keyIntensity;
    const azRad = (vfx.keyAzimuthDeg * Math.PI) / 180;
    h.keyLight.position.set(Math.sin(azRad) * 6.4, 6.5, Math.cos(azRad) * 6.4);

    h.rimLight.color.set(vfx.rimColorHex);
    h.rimLight.intensity = vfx.rimIntensity;
    h.scene.environmentIntensity = vfx.envIntensity;

    if (h.bloomPass) {
      h.bloomPass.strength = vfx.bloomStrength;
      h.bloomPass.threshold = vfx.bloomThreshold;
    }
    if (h.chromaPass) {
      h.chromaPass.uniforms.uAberration.value = vfx.chromaticAberration;
      h.chromaPass.uniforms.uVignette.value = vfx.vignette;
      h.chromaPass.uniforms.uGrain.value = vfx.grain;
      h.chromaPass.uniforms.uScanlines.value = vfx.scanlines;
      h.chromaPass.uniforms.uGlitch.value = vfx.glitch;
    }
  }, [vfx]);

  const applyMoodPreset = (moodId: ThreeLightingMood) => {
    const m = THREE_MOOD_PRESETS.find((item) => item.id === moodId) || THREE_MOOD_PRESETS[0];
    setRigParams((p) => ({ ...p, mood: moodId }));
    setVfx((prev) => ({
      ...prev,
      mood: moodId,
      keyIntensity: m.keyIntensity,
      fogDensity: m.fogDensity,
      rimColorHex: `#${m.rimColor.toString(16).padStart(6, '0')}`,
    }));
  };

  const applyVfxPostPreset = (preset: CgiVfxPostPreset) => {
    setVfx((prev) => ({
      ...prev,
      bloomStrength: preset.bloomStrength,
      bloomThreshold: preset.bloomThreshold,
      chromaticAberration: preset.chromaticAberration,
      vignette: preset.vignette,
      grain: preset.grain,
      scanlines: preset.scanlines,
      glitch: preset.glitch,
    }));
    notify(`Applied ${preset.label} compositor rack.`);
  };

  const addGpuParticleNode = (presetId = GPU_PARTICLE_PRESETS[0].id) => {
    const preset =
      GPU_PARTICLE_PRESETS.find((p) => p.id === presetId) ?? GPU_PARTICLE_PRESETS[0];
    const count = objects.filter((o) => o.kind === 'gpu_particles').length + 1;
    const id = `particles-${Date.now().toString(36)}`;
    const next: StudioSceneObjectSpec = {
      id,
      name: count === 1 ? preset.label : `${preset.label} ${count}`,
      kind: 'gpu_particles',
      position: { x: 0, y: 1.05, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      colorHex: preset.config.colorStartHex,
      metalness: 0,
      roughness: 1,
      emissiveIntensity: 1,
      wireframe: false,
      shaderMode: 'pbr',
      visible: true,
      keyframes: [],
      particleConfig: { ...preset.config },
    };
    setObjects((prev) => [...prev, next]);
    setSelectedId(id);
    setInspectorTab('object');
    notify(`Spawned GPU Particle Field (${preset.label}).`);
  };

  const applyCgiSceneTemplate = (tpl: CgiSceneTemplate) => {
    const m = THREE_MOOD_PRESETS.find((item) => item.id === tpl.mood) || THREE_MOOD_PRESETS[0];
    const post =
      CGI_VFX_POST_PRESETS.find((v) => v.id === tpl.vfxPresetId) || CGI_VFX_POST_PRESETS[0];
    const partPreset =
      GPU_PARTICLE_PRESETS.find((p) => p.id === tpl.particlePresetId) || GPU_PARTICLE_PRESETS[0];

    setRigParams((p) => ({
      ...p,
      rigId: tpl.rigId,
      finish: tpl.finish,
      accentHex: tpl.accentHex,
      mood: tpl.mood,
    }));
    setCameraRigPath(tpl.cameraRigPath);
    setVfx((prev) => ({
      ...prev,
      mood: tpl.mood,
      keyIntensity: m.keyIntensity,
      fogDensity: m.fogDensity,
      rimColorHex: `#${m.rimColor.toString(16).padStart(6, '0')}`,
      bloomStrength: post.bloomStrength,
      bloomThreshold: post.bloomThreshold,
      chromaticAberration: post.chromaticAberration,
      vignette: post.vignette,
      grain: post.grain,
      scanlines: post.scanlines,
      glitch: post.glitch,
    }));

    const stamp = Date.now().toString(36);
    const particleId = `particles-${stamp}`;
    const builtObjects: StudioSceneObjectSpec[] = [
      {
        id: 'hero_rig',
        name: 'Hero Procedural Rig',
        kind: 'hero_rig',
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        colorHex: tpl.accentHex,
        metalness: 0.9,
        roughness: 0.2,
        emissiveIntensity: 0.85,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        keyframes: [],
      },
      {
        id: particleId,
        name: partPreset.label,
        kind: 'gpu_particles',
        position: { x: 0, y: tpl.rigId === 'aurora_portal' ? 0.45 : 0.95, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        colorHex: partPreset.config.colorStartHex,
        metalness: 0,
        roughness: 1,
        emissiveIntensity: 1,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        keyframes: [],
        particleConfig: { ...partPreset.config },
      },
      ...tpl.props.map((pr, idx) => {
        const meta = CUSTOM_PROP_CATALOG.find((c) => c.kind === pr.kind) || CUSTOM_PROP_CATALOG[0];
        return {
          id: `prop-${pr.kind}-${stamp}-${idx}`,
          name: meta.shortLabel,
          kind: pr.kind,
          position: { ...meta.defaultPos },
          rotation: { x: 0, y: 0, z: 0 },
          scale: 1,
          colorHex: pr.colorHex ?? meta.defaultColor,
          metalness: 0.8,
          roughness: 0.2,
          emissiveIntensity: pr.shaderMode === 'hologram' ? 0.95 : 0.3,
          wireframe: false,
          shaderMode: pr.shaderMode,
          visible: true,
          keyframes: [],
        } satisfies StudioSceneObjectSpec;
      }),
    ];

    setObjects(builtObjects);
    setSelectedId(particleId);
    setPlaying(true);
    notify(`Loaded "${tpl.label}" 3D CGI composition template.`);
  };

  const handleAutoStageShot = () => {
    const tpl = CGI_SCENE_TEMPLATES[0];
    applyCgiSceneTemplate(tpl);
    setObjects((prev) =>
      prev.map((obj) =>
        obj.id === 'hero_rig'
          ? {
              ...obj,
              keyframes: [
                {
                  id: 'auto-kf-start',
                  frame: 0,
                  position: { ...obj.position },
                  rotation: { x: 0, y: 0, z: 0 },
                  scale: obj.scale,
                },
                {
                  id: 'auto-kf-end',
                  frame: TOTAL_STUDIO_FRAMES - 1,
                  position: { ...obj.position },
                  rotation: { x: 0, y: Number((Math.PI * 2).toFixed(3)), z: 0 },
                  scale: obj.scale,
                },
              ],
            }
          : obj,
      ),
    );
    setPlaying(true);
    notify(
      `Auto-staged "${tpl.label}" with orbital camera, GPU particles, and 360° turntable keyframes.`,
    );
  };

  const addCustomProp = (kind: CustomPropKind) => {
    const meta = CUSTOM_PROP_CATALOG.find((c) => c.kind === kind) || CUSTOM_PROP_CATALOG[0];
    const count = objects.filter((o) => o.kind === kind).length + 1;
    const offset = (count - 1) * 0.35;
    const id = `prop-${kind}-${Date.now().toString(36)}`;
    const next: StudioSceneObjectSpec = {
      id,
      name: `${meta.shortLabel} ${count}`,
      kind,
      position: {
        x: Number((meta.defaultPos.x + offset).toFixed(2)),
        y: meta.defaultPos.y,
        z: Number((meta.defaultPos.z + offset * 0.5).toFixed(2)),
      },
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      colorHex: meta.defaultColor,
      metalness: 0.75,
      roughness: 0.22,
      emissiveIntensity: kind === 'holo_ring' || kind === 'light_cone' ? 0.85 : 0.12,
      wireframe: false,
      shaderMode: kind === 'holo_ring' ? 'hologram' : 'pbr',
      visible: true,
      keyframes: [],
    };
    setObjects((prev) => [...prev, next]);
    setSelectedId(id);
    setInspectorTab('object');
    if (gizmoMode === 'orbit') setGizmoMode('translate');
    notify(`Added ${next.name} to scene.`);
  };

  const addPrimitiveObject = (kind: PrimitiveKind) => {
    const meta = PRIMITIVE_CATALOG.find((c) => c.kind === kind) || PRIMITIVE_CATALOG[0];
    const count = objects.filter((o) => o.kind === kind).length + 1;
    const offset = (count - 1) * 0.45;
    const id = `prim-${kind}-${Date.now().toString(36)}`;
    const next: StudioSceneObjectSpec = {
      id,
      name: `${meta.shortLabel} ${count}`,
      kind,
      customText: kind === 'text_3d' ? rigParams.titleText || 'STUDIO 3D' : undefined,
      position: {
        x: kind === 'terrain_mesh' || kind === 'tube_cable' ? 0 : Number((meta.defaultPos.x + offset).toFixed(2)),
        y: meta.defaultPos.y,
        z: kind === 'terrain_mesh' || kind === 'tube_cable' ? 0 : Number((meta.defaultPos.z + offset * 0.4).toFixed(2)),
      },
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      colorHex: meta.defaultColor,
      metalness: kind === 'terrain_mesh' ? 0.15 : kind === 'scene_light' ? 0 : 0.72,
      roughness: kind === 'terrain_mesh' ? 0.85 : 0.24,
      emissiveIntensity: kind === 'scene_light' ? 1.8 : 0.08,
      wireframe: false,
      shaderMode: 'pbr',
      surfaceTexture: kind === 'terrain_mesh' ? 'grid' : 'solid',
      visible: true,
      keyframes: [],
    };
    setObjects((prev) => [...prev, next]);
    setSelectedId(id);
    setInspectorTab('object');
    if (gizmoMode === 'orbit' && kind !== 'terrain_mesh') setGizmoMode('translate');
    notify(`Created ${next.name}.`);
  };

  const handleDuplicateObject = (id: string) => {
    const source = objects.find((o) => o.id === id);
    if (!source || source.kind === 'hero_rig') return;
    const copyId = `${source.kind}-${Date.now().toString(36)}`;
    const clone: StudioSceneObjectSpec = {
      ...source,
      id: copyId,
      name: `${source.name} Copy`,
      position: {
        x: Number((source.position.x + 0.65).toFixed(2)),
        y: source.position.y,
        z: Number((source.position.z + 0.45).toFixed(2)),
      },
      keyframes: [],
      particleConfig: source.particleConfig ? { ...source.particleConfig } : undefined,
      aiBlueprint: source.aiBlueprint
        ? { ...source.aiBlueprint, parts: source.aiBlueprint.parts.map((p) => ({ ...p })) }
        : undefined,
    };
    setObjects((prev) => [...prev, clone]);
    setSelectedId(copyId);
    notify(`Duplicated ${source.name}.`);
  };

  const handleSnapToGround = (id: string) => {
    setObjects((prev) =>
      prev.map((o) =>
        o.id === id ? { ...o, position: { ...o.position, y: snapObjectToGroundY(o.kind, o.scale) } } : o,
      ),
    );
    notify('Snapped selected object flush to Y=0 studio floor.');
  };

  const handleAiBuild3D = async (mode: 'object' | 'scene') => {
    const prompt = aiPrompt.trim() || AI_3D_QUICK_PROMPTS[0].prompt;
    setAiGenerating(true);
    setNotice(null);
    try {
      let blueprint;
      let providerLabel = 'Cloud Parametric 3D';
      try {
        const res = await api.generateAi3DObject({
          prompt,
          accentHex: rigParams.accentHex,
          mode,
        });
        blueprint = res.blueprint;
        providerLabel = res.provider === 'gemini' ? 'Gemini AI 3D' : 'Cloud 3D Engine';
      } catch {
        blueprint = synthesizeProcedural3DBlueprint(prompt, rigParams.accentHex);
      }

      const id = `ai-${Date.now().toString(36)}`;
      const heroVisible = objects.some((o) => o.id === 'hero_rig' && o.visible);
      const existingAiCount = objects.filter((o) => o.kind === 'ai_composite').length;
      const spawnPos =
        mode === 'scene'
          ? { x: 0, y: 0, z: 0 }
          : heroVisible && existingAiCount === 0
            ? { x: -1.85, y: 0, z: 0.45 }
            : {
                x: Number((((existingAiCount % 3) - 1) * 1.6).toFixed(2)),
                y: 0,
                z: existingAiCount > 0 ? 0.75 : 0,
              };

      const aiObj: StudioSceneObjectSpec = {
        id,
        name: blueprint.name,
        kind: 'ai_composite',
        position: spawnPos,
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        colorHex: rigParams.accentHex,
        metalness: 0.75,
        roughness: 0.25,
        emissiveIntensity: 0.3,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        keyframes: [],
        aiBlueprint: blueprint,
      };

      if (mode === 'scene') {
        const pPreset =
          GPU_PARTICLE_PRESETS.find((p) => p.id === blueprint.suggestedParticlePreset) ??
          GPU_PARTICLE_PRESETS[0];
        const particleId = `particles-${Date.now().toString(36)}`;
        const keyLightId = `light-${Date.now().toString(36)}`;
        setRigParams((p) => ({ ...p, finish: blueprint.recommendedFinish }));
        setObjects((prev) => {
          const heroBase = prev.find((o) => o.id === 'hero_rig') ?? {
            id: 'hero_rig',
            name: 'Hero Procedural Rig',
            kind: 'hero_rig' as const,
            position: { x: 0, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: 1,
            colorHex: rigParams.accentHex,
            metalness: 0.85,
            roughness: 0.22,
            emissiveIntensity: 0.5,
            wireframe: false,
            shaderMode: 'pbr' as const,
            visible: false,
            keyframes: [],
          };
          return [
            { ...heroBase, visible: false },
            aiObj,
            {
              id: keyLightId,
              name: 'AI Rim Point Light',
              kind: 'scene_light',
              position: { x: 2.2, y: 2.4, z: 1.8 },
              rotation: { x: 0, y: 0, z: 0 },
              scale: 1,
              colorHex: rigParams.accentHex,
              metalness: 0,
              roughness: 0.2,
              emissiveIntensity: 1.6,
              wireframe: false,
              shaderMode: 'pbr',
              visible: true,
              keyframes: [],
            },
            {
              id: particleId,
              name: pPreset.label,
              kind: 'gpu_particles',
              position: { x: 0, y: 1.25, z: 0 },
              rotation: { x: 0, y: 0, z: 0 },
              scale: 1.25,
              colorHex: pPreset.config.colorStartHex,
              metalness: 0,
              roughness: 1,
              emissiveIntensity: 1,
              wireframe: false,
              shaderMode: 'pbr',
              visible: true,
              keyframes: [],
              particleConfig: {
                ...pPreset.config,
                count: Math.min(pPreset.config.count, 1200),
                pointSize: Math.min(pPreset.config.pointSize, 10),
                spread: Math.max(pPreset.config.spread, 1.45),
              },
            },
          ];
        });
        setCameraRigPath('turntable_360');
        setPlaying(true);
      } else {
        setObjects((prev) => [...prev, aiObj]);
      }

      setSelectedId(id);
      setInspectorTab('object');
      notify(
        `${providerLabel}: Built ${blueprint.parts.length}-part "${blueprint.name}" (${blueprint.category}).`,
      );
    } finally {
      setAiGenerating(false);
    }
  };

  const handleImport3DFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    try {
      let loadedGroup: THREE.Group;
      if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        const buf = await file.arrayBuffer();
        const loader = new GLTFLoader();
        const gltf = await loader.parseAsync(buf, '');
        loadedGroup = gltf.scene;
      } else if (lower.endsWith('.obj')) {
        const text = await file.text();
        const loader = new OBJLoader();
        loadedGroup = loader.parse(text);
      } else {
        notify('Unsupported 3D file. Please choose a .glb, .gltf, or .obj file.');
        return;
      }

      // Normalize scale to ~1.8m studio hero size and ground flush at y = 0
      const box = new THREE.Box3().setFromObject(loadedGroup);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const normScale = 1.8 / maxDim;
      loadedGroup.scale.multiplyScalar(normScale);
      loadedGroup.position.set(
        -center.x * normScale,
        -box.min.y * normScale,
        -center.z * normScale,
      );

      const wrapper = new THREE.Group();
      wrapper.add(loadedGroup);
      const key = `imp-${Date.now().toString(36)}`;
      importedModelMapRef.current.set(key, wrapper);

      const objId = `model-${Date.now().toString(36)}`;
      const next: StudioSceneObjectSpec = {
        id: objId,
        name: file.name.replace(/\.(glb|gltf|obj)$/i, '').slice(0, 32),
        kind: 'imported_model',
        importedModelKey: key,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        colorHex: '#CBD5E1',
        metalness: 0.5,
        roughness: 0.4,
        emissiveIntensity: 0,
        wireframe: false,
        shaderMode: 'pbr',
        visible: true,
        keyframes: [],
      };
      setObjects((prev) => [...prev, next]);
      setSelectedId(objId);
      setInspectorTab('object');
      notify(`Imported ${file.name} into 3D viewport.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to parse 3D file');
    }
  };

  const deleteSelectedProp = (id: string) => {
    if (id === 'hero_rig') return;
    setObjects((prev) => prev.filter((o) => o.id !== id));
    if (selectedId === id) setSelectedId('hero_rig');
  };

  const updateSelectedObject = (updater: (obj: StudioSceneObjectSpec) => StudioSceneObjectSpec) => {
    setObjects((prev) => prev.map((o) => (o.id === selectedId ? updater(o) : o)));
  };

  const handleSetKeyframe = () => {
    const frame = Math.round(currentFrame);
    updateSelectedObject((obj) => ({
      ...obj,
      keyframes: upsertThreeKeyframe(obj.keyframes, {
        frame,
        position: obj.position,
        rotation: obj.rotation,
        scale: obj.scale,
      }),
    }));
    notify(`Keyframe set for ${selectedObject.name} at frame ${frame}.`);
  };

  const handleRemoveKeyframe = () => {
    const frame = Math.round(currentFrame);
    updateSelectedObject((obj) => ({
      ...obj,
      keyframes: removeThreeKeyframe(obj.keyframes, frame),
    }));
    notify(`Removed keyframe at frame ${frame}.`);
  };

  const handleScrubFrame = (nextFrame: number) => {
    setPlaying(false);
    setCurrentFrame(nextFrame);
    frameRef.current = nextFrame;
  };

  const handleExportGlb = async () => {
    const h = handlesRef.current;
    if (!h) return;
    setBusyAction('glb');
    setNotice(null);
    try {
      const exportTargets: THREE.Object3D[] = [];
      if (h.heroWrapper.visible) exportTargets.push(h.heroWrapper);
      for (const built of h.propInstances.values()) {
        if (built.group.visible) exportTargets.push(built.group);
      }
      for (const built of h.particleInstances.values()) {
        if (built.group.visible) exportTargets.push(built.group);
      }
      if (exportTargets.length === 0) {
        notify('Enable at least one visible 3D object before exporting .GLB.');
        return;
      }
      const blob = await exportStudioSceneToGlb(exportTargets);
      downloadBlob(blob, `studio-${rigParams.rigId}.glb`);
      notify('Exported binary .GLB 3D scene.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'GLB export failed');
    } finally {
      setBusyAction(null);
    }
  };

  const setEmitterGizmosVisible = (visible: boolean) => {
    const h = handlesRef.current;
    if (!h) return;
    for (const built of h.particleInstances.values()) {
      built.group.traverse((child) => {
        if (child.userData?.isEmitterGizmo) child.visible = visible;
      });
    }
  };

  const handleRenderStill = async (bakeToProject: boolean) => {
    const h = handlesRef.current;
    if (!h) return;
    setBusyAction('still');
    setNotice(null);
    try {
      // Hide gizmos cleanly during render capture
      const prevGizmo = h.transformControls.getHelper().visible;
      h.transformControls.getHelper().visible = false;
      setEmitterGizmosVisible(false);
      h.renderCurrentFrame();
      const blob = await new Promise<Blob | null>((resolve) =>
        h.renderer.domElement.toBlob((b) => resolve(b), 'image/png'),
      );
      h.transformControls.getHelper().visible = prevGizmo;
      setEmitterGizmosVisible(true);
      h.renderCurrentFrame();

      if (!blob) throw new Error('Unable to capture 3D PNG frame');
      const filename = `3d-${rigParams.rigId}-${Date.now()}.png`;
      if (bakeToProject && onBakeStill) {
        await onBakeStill(blob, filename);
        notify('3D render baked & added to project timeline.');
      } else {
        downloadBlob(blob, filename);
        notify('Downloaded high-resolution PNG render.');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Render capture failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecordWebm = async (bakeToProject: boolean) => {
    const h = handlesRef.current;
    if (!h) return;
    const canvas = h.renderer.domElement;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      notify('WebM motion recording is unavailable in this browser.');
      return;
    }

    setBusyAction('video');
    setNotice('Recording 4s animated 3D pass...');
    const prevGizmo = h.transformControls.getHelper().visible;
    h.transformControls.getHelper().visible = false;
    setEmitterGizmosVisible(false);
    const wasPlaying = playing;
    setPlaying(true);

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const blob = await new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error('WebM MediaRecorder capture failed'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
        recorder.start(100);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 4000);
      });

      const filename = `3d-${rigParams.rigId}-${Date.now()}.webm`;
      if (bakeToProject && onBakeVideo) {
        await onBakeVideo(blob, filename);
        notify('3D motion clip baked & added to project timeline.');
      } else {
        downloadBlob(blob, filename);
        notify('Downloaded animated 3D WebM video.');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '3D video capture failed');
    } finally {
      h.transformControls.getHelper().visible = prevGizmo;
      setEmitterGizmosVisible(true);
      if (!wasPlaying) setPlaying(false);
      setBusyAction(null);
    }
  };

  const handleCopyBlenderScript = async () => {
    try {
      await navigator.clipboard.writeText(generatedBlenderScript);
      notify('Copied Blender Cycles Python script to clipboard.');
    } catch {
      notify('Use Download .PY to save the script.');
    }
  };

  const handleDownloadBlenderScript = () => {
    const blob = new Blob([generatedBlenderScript], { type: 'text/x-python' });
    downloadBlob(blob, `scene-${rigParams.rigId}.py`);
    notify('Downloaded Blender Cycles .py script.');
  };

  const handleQueueBlenderJob = async () => {
    if (!onQueueBlender) return;
    setBlenderQueueBusy(true);
    try {
      const [width, height] = blenderRes === '1920x1080' ? [1920, 1080] : [1280, 720];
      await onQueueBlender({
        templateId: rigParams.rigId,
        titleText: rigParams.titleText,
        width,
        height,
        frameCount: TOTAL_STUDIO_FRAMES,
        samples: blenderSamples,
        primaryColorHex: rigParams.accentHex,
        cameraOrbitDegrees: blenderOrbitDeg,
        finish: rigParams.finish,
        bloomStrength: vfx.bloomStrength,
        renderEngine: blenderEngine,
        transparentFilm: blenderTransparent,
        objects,
      });
      notify(`Full-scene Blender (${blenderEngine}) job queued with ${objects.length} object(s).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to queue Blender job');
    } finally {
      setBlenderQueueBusy(false);
    }
  };

  const hasKeyframeAtCurrent = selectedObject.keyframes.some(
    (k) => k.frame === Math.round(currentFrame),
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0B0F18] text-slate-100 overflow-hidden shadow-2xl">
      {/* Top Studio Workbench Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-white/10 bg-[#090D16] flex flex-wrap items-center justify-between gap-2.5">
        {/* Transform & Gizmo Bar */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-[#101726] border border-white/10 rounded-lg p-0.5">
            {(
              [
                { id: 'orbit', label: 'Orbit', icon: MousePointer, shortcut: 'Esc' },
                { id: 'translate', label: 'Move', icon: Move, shortcut: 'G' },
                { id: 'rotate', label: 'Rotate', icon: RotateCw, shortcut: 'R' },
                { id: 'scale', label: 'Scale', icon: Scale, shortcut: 'S' },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              const active = gizmoMode === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  title={`${tool.label} (${tool.shortcut})`}
                  onClick={() => setGizmoMode(tool.id)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tool.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setZenMode((z) => !z)}
            title="Toggle Zen Viewport (H)"
            className="px-2.5 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172034] border border-white/10 text-xs text-slate-300 flex items-center gap-1.5 whitespace-nowrap"
          >
            {zenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{zenMode ? 'Show Panels' : 'Zen View'}</span>
          </button>
        </div>

        {/* Camera Presets */}
        <div className="flex items-center gap-1 flex-wrap">
          {(Object.keys(THREE_CAMERA_PRESETS) as ThreeCameraPreset[]).map((camKey) => (
            <button
              key={camKey}
              type="button"
              onClick={() => {
                setCameraRigPath('manual');
                setRigParams((p) => ({ ...p, cameraPreset: camKey }));
                cameraTransitionRef.current = { active: true, preset: camKey };
              }}
              className={`px-2 py-1 rounded text-[11px] border whitespace-nowrap ${
                cameraRigPath === 'manual' && rigParams.cameraPreset === camKey
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                  : 'bg-[#101726] border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              {THREE_CAMERA_PRESETS[camKey].label}
            </button>
          ))}
        </div>

        {/* Free Export & Timeline Bake Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {brandKit && (
            <button
              type="button"
              onClick={() => applyBrandKitTo3D(false)}
              title={`Sync 3D hero title & accent colors with ${brandKit.brandName}`}
              className="px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-xs font-medium text-indigo-200 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Sync Brand Kit</span>
            </button>
          )}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleAutoStageShot}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-semibold text-emerald-200 flex items-center gap-1.5 whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Auto-Stage Shot</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleExportGlb()}
            className="px-2.5 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172034] border border-white/15 text-xs font-medium text-slate-100 flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5 text-emerald-400" />
            <span>{busyAction === 'glb' ? 'Exporting...' : 'Export .GLB'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleRenderStill(Boolean(onBakeStill))}
            className="px-2.5 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172034] border border-white/15 text-xs font-medium text-slate-100 flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" />
            <span>{onBakeStill ? 'Bake 3D Still' : 'Render PNG'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleRecordWebm(Boolean(onBakeVideo))}
            className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            <Video className="w-3.5 h-3.5" />
            <span>
              {busyAction === 'video'
                ? 'Capturing 4s...'
                : onBakeVideo
                  ? 'Bake 3D Clip'
                  : 'Capture WebM'}
            </span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-1.5 bg-[#0F1729] border-b border-sky-400/25 flex items-center justify-between text-xs text-sky-200">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-400 hover:text-slate-200 text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Pane Authoring Workbench */}
      <div
        className={`grid gap-0 ${
          zenMode
            ? 'grid-cols-1'
            : 'grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)_316px]'
        }`}
      >
        {/* Left Pane: AI 3D Creator, Create Any Object, Outliner & Rigs */}
        {!zenMode && (
          <aside className="order-2 lg:order-1 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#0D121E] p-2.5 space-y-2.5 max-h-[580px] overflow-y-auto">
            {/* AI 3D & Blender Object Generator */}
            <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-400/30 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-mono uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  <span>AI 3D &amp; Blender Creator</span>
                </h3>
                <span className="text-[10px] font-mono text-emerald-300">Free</span>
              </div>

              <input
                type="text"
                aria-label="Describe any 3D object or CGI scene"
                placeholder="Describe any object (e.g. hoverbike, watch, pavilion)..."
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && aiPrompt.trim() && !aiGenerating) {
                    e.preventDefault();
                    void handleAiBuild3D('object');
                  }
                }}
                className="w-full px-2 py-1 rounded-lg bg-[#070B12] border border-white/15 text-xs text-slate-100 placeholder:text-slate-500"
              />

              <div className="grid grid-cols-3 gap-1">
                {AI_3D_QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => setAiPrompt(q.prompt)}
                    className="px-1.5 py-0.5 rounded bg-[#090E18] hover:bg-sky-500/20 border border-white/10 text-[10px] text-slate-300 hover:text-sky-200 truncate text-center"
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={aiGenerating}
                  onClick={() => void handleAiBuild3D('object')}
                  className="px-2 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  <span>{aiGenerating ? 'Building...' : 'AI Build Object'}</span>
                </button>
                <button
                  type="button"
                  disabled={aiGenerating}
                  onClick={() => void handleAiBuild3D('scene')}
                  className="px-2 py-1 rounded-lg bg-[#101726] hover:bg-[#172136] border border-sky-400/40 text-sky-200 text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>AI Build Scene</span>
                </button>
              </div>
            </div>

            {/* Create Any Object Palette + Import GLB/OBJ */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Create Any Object</span>
                </h3>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="px-2 py-0.5 rounded bg-[#101726] hover:bg-[#172136] border border-white/15 text-[10px] text-slate-200 flex items-center gap-1"
                >
                  <Upload className="w-2.5 h-2.5 text-sky-400" />
                  <span>Import .GLB/.OBJ</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".glb,.gltf,.obj"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImport3DFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="grid grid-cols-3 bg-[#070B12] border border-white/10 rounded-lg p-0.5 text-[10px] font-medium">
                <button
                  type="button"
                  onClick={() => setCreateTab('primitives')}
                  className={`py-1 rounded ${
                    createTab === 'primitives' ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400'
                  }`}
                >
                  Meshes
                </button>
                <button
                  type="button"
                  onClick={() => setCreateTab('props')}
                  className={`py-1 rounded ${
                    createTab === 'props' ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400'
                  }`}
                >
                  Sculpt VFX
                </button>
                <button
                  type="button"
                  onClick={() => setCreateTab('rigs')}
                  className={`py-1 rounded ${
                    createTab === 'rigs' ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400'
                  }`}
                >
                  Templates
                </button>
              </div>

              {createTab === 'primitives' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-3 gap-1">
                    {PRIMITIVE_CATALOG.map((prim) => (
                      <button
                        key={prim.kind}
                        type="button"
                        onClick={() => addPrimitiveObject(prim.kind)}
                        className="px-1.5 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172136] border border-white/10 hover:border-sky-400/40 text-[10px] font-medium text-slate-200 text-left flex items-center gap-1 truncate"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: prim.defaultColor }}
                        />
                        <span className="truncate">{prim.shortLabel}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => addGpuParticleNode('solar_sparks')}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-[11px] font-semibold text-amber-200 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>+ GPU Particle Node</span>
                  </button>
                </div>
              )}

              {createTab === 'props' && (
                <div className="grid grid-cols-2 gap-1.5">
                  {CUSTOM_PROP_CATALOG.map((prop) => (
                    <button
                      key={prop.kind}
                      type="button"
                      onClick={() => addCustomProp(prop.kind)}
                      className="px-2 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172136] border border-white/10 hover:border-sky-400/40 text-[11px] font-medium text-slate-200 text-left flex items-center gap-1.5 truncate"
                    >
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: prop.defaultColor }}
                      />
                      <span className="truncate">{prop.shortLabel}</span>
                    </button>
                  ))}
                </div>
              )}

              {createTab === 'rigs' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {CGI_SCENE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyCgiSceneTemplate(tpl)}
                        className="px-2 py-1.5 rounded-lg border border-white/10 bg-[#101726] hover:border-amber-400/50 hover:bg-amber-500/10 text-left transition-colors"
                      >
                        <p className="text-[11px] font-semibold text-slate-100 truncate">{tpl.label}</p>
                        <p className="text-[10px] text-slate-400 truncate">{tpl.subtitle}</p>
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
                    {THREE_RIG_PRESETS.map((rig) => (
                      <button
                        key={rig.id}
                        type="button"
                        onClick={() => setRigParams((p) => ({ ...p, rigId: rig.id }))}
                        className={`px-2 py-1.5 rounded-lg border text-left transition-colors ${
                          rigParams.rigId === rig.id
                            ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                            : 'bg-[#101726] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <p className="text-[10px] font-medium truncate">{rig.label}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Scene Outliner Hierarchy */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-400 whitespace-nowrap flex items-center gap-1">
                  <Layers className="w-3 h-3 text-sky-400" />
                  <span>Outliner ({objects.length})</span>
                </h3>
                <span className="text-[10px] font-mono text-slate-500 whitespace-nowrap">
                  Multi-Object
                </span>
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                {objects.map((obj) => {
                  const active = obj.id === selectedId;
                  return (
                    <div
                      key={obj.id}
                      className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg border text-xs transition-colors ${
                        active
                          ? 'bg-sky-500/15 border-sky-400/50 text-sky-100'
                          : 'bg-[#101726] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(obj.id)}
                        className="flex-1 text-left truncate font-medium flex items-center gap-1.5 min-w-0"
                      >
                        {obj.kind === 'gpu_particles' ? (
                          <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                        ) : obj.kind === 'scene_light' ? (
                          <Sun className="w-3 h-3 text-amber-300 shrink-0" />
                        ) : (
                          <Box className="w-3 h-3 text-sky-400 shrink-0" />
                        )}
                        <span className="truncate">{obj.name}</span>
                        {obj.keyframes.length > 0 && (
                          <span className="text-[10px] font-mono text-amber-300 tabular-nums shrink-0">
                            ◆{obj.keyframes.length}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        aria-label={obj.visible ? `Hide ${obj.name}` : `Show ${obj.name}`}
                        onClick={() =>
                          setObjects((prev) =>
                            prev.map((o) => (o.id === obj.id ? { ...o, visible: !o.visible } : o)),
                          )
                        }
                        className="p-1 text-slate-400 hover:text-slate-100"
                      >
                        {obj.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>

                      {obj.kind !== 'hero_rig' && (
                        <>
                          <button
                            type="button"
                            aria-label={`Duplicate ${obj.name}`}
                            onClick={() => handleDuplicateObject(obj.id)}
                            className="p-1 text-slate-500 hover:text-sky-300"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${obj.name}`}
                            onClick={() => deleteSelectedProp(obj.id)}
                            className="p-1 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        )}

        {/* Center Isolated WebGL Viewport */}
        <div className="order-1 lg:order-2 relative bg-[#070B12] flex flex-col">
          <div
            ref={mountRef}
            className={`w-full cursor-grab active:cursor-grabbing ${
              compactModal ? 'h-[360px] lg:h-[440px]' : 'h-[380px] lg:h-[520px]'
            }`}
          />
          <div className="px-3 py-1.5 border-t border-white/10 bg-[#090D16] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
            <span>
              Selected: <strong className="text-sky-300">{selectedObject.name}</strong>
            </span>
            <span>Click Mesh to Select · G Move · R Rotate · S Scale · Space Play</span>
          </div>
        </div>

        {/* Right Inspector: Object & PBR / Lighting & Post-FX / Blender Cycles */}
        {!zenMode && (
          <aside className="order-3 border-t lg:border-t-0 lg:border-l border-white/10 bg-[#0D121E] flex flex-col">
            <div className="grid grid-cols-3 border-b border-white/10 bg-[#0A0E17] text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setInspectorTab('object')}
                className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
                  inspectorTab === 'object'
                    ? 'border-sky-400 text-sky-300 bg-[#11192B]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Object</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('vfx')}
                className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
                  inspectorTab === 'vfx'
                    ? 'border-sky-400 text-sky-300 bg-[#11192B]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Lights &amp; FX</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('blender')}
                className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition-colors whitespace-nowrap ${
                  inspectorTab === 'blender'
                    ? 'border-sky-400 text-sky-300 bg-[#11192B]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>Blender .PY</span>
              </button>
            </div>

            <div className="p-3 space-y-3.5 overflow-y-auto max-h-[520px]">
              {inspectorTab === 'object' && (
                <ThreeObjectInspector
                  selectedObject={selectedObject}
                  rigParams={rigParams}
                  onUpdateRigParams={setRigParams}
                  onUpdateSelectedObject={updateSelectedObject}
                  onDuplicateObject={handleDuplicateObject}
                  onSnapToGround={handleSnapToGround}
                />
              )}

              {inspectorTab === 'vfx' && (
                <div className="space-y-3">
                  <div>
                    <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block mb-1.5">
                      Studio Lighting Preset
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {THREE_MOOD_PRESETS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => applyMoodPreset(m.id)}
                          className={`px-2 py-1.5 rounded border text-xs ${
                            vfx.mood === m.id
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-[#101726] border-white/10 text-slate-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                      <span>Key Light Intensity</span>
                      <span className="text-sky-300">{vfx.keyIntensity.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={4.5}
                      step={0.1}
                      value={vfx.keyIntensity}
                      onChange={(e) =>
                        setVfx((p) => ({ ...p, keyIntensity: Number(e.target.value) }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                      <span>Key Light Azimuth</span>
                      <span className="text-sky-300">{vfx.keyAzimuthDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={vfx.keyAzimuthDeg}
                      onChange={(e) =>
                        setVfx((p) => ({ ...p, keyAzimuthDeg: Number(e.target.value) }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-slate-300">
                      <input
                        type="color"
                        value={vfx.rimColorHex}
                        onChange={(e) => setVfx((p) => ({ ...p, rimColorHex: e.target.value }))}
                        className="w-7 h-6 rounded bg-[#070B12] border border-white/15"
                      />
                      <span>Rim Color</span>
                    </label>
                    <label className="flex-1 block">
                      <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                        <span>Rim Power</span>
                        <span className="text-sky-300">{vfx.rimIntensity.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={3.5}
                        step={0.1}
                        value={vfx.rimIntensity}
                        onChange={(e) =>
                          setVfx((p) => ({ ...p, rimIntensity: Number(e.target.value) }))
                        }
                        className="w-full accent-sky-400"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                      <span>HDRI Reflections</span>
                      <span className="text-sky-300">{vfx.envIntensity.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2.4}
                      step={0.05}
                      value={vfx.envIntensity}
                      onChange={(e) =>
                        setVfx((p) => ({ ...p, envIntensity: Number(e.target.value) }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </label>

                  <div className="pt-2 border-t border-white/10 space-y-2.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block">
                      Compositor VFX Look Presets
                    </span>

                    <div className="grid grid-cols-2 gap-1.5">
                      {CGI_VFX_POST_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyVfxPostPreset(preset)}
                          className="px-2 py-1.5 rounded border border-white/10 bg-[#101726] hover:border-sky-400/50 hover:bg-sky-500/15 text-[11px] text-slate-200 text-left truncate transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <label className="block">
                      <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>Unreal Bloom Strength</span>
                        <span className="text-sky-300">{vfx.bloomStrength.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.4}
                        step={0.04}
                        value={vfx.bloomStrength}
                        onChange={(e) =>
                          setVfx((p) => ({ ...p, bloomStrength: Number(e.target.value) }))
                        }
                        className="w-full accent-sky-400"
                      />
                    </label>

                    <label className="block">
                      <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>Chromatic Aberration</span>
                        <span className="text-sky-300">
                          {(vfx.chromaticAberration * 1000).toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.008}
                        step={0.0004}
                        value={vfx.chromaticAberration}
                        onChange={(e) =>
                          setVfx((p) => ({
                            ...p,
                            chromaticAberration: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-sky-400"
                      />
                    </label>

                    <label className="block">
                      <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>Cinema Vignette</span>
                        <span className="text-sky-300">{Math.round(vfx.vignette * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.75}
                        step={0.03}
                        value={vfx.vignette}
                        onChange={(e) => setVfx((p) => ({ ...p, vignette: Number(e.target.value) }))}
                        className="w-full accent-sky-400"
                      />
                    </label>

                    <label className="block">
                      <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>Film Grain</span>
                        <span className="text-sky-300">{(vfx.grain * 100).toFixed(1)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.12}
                        step={0.005}
                        value={vfx.grain}
                        onChange={(e) => setVfx((p) => ({ ...p, grain: Number(e.target.value) }))}
                        className="w-full accent-sky-400"
                      />
                    </label>

                    <label className="block">
                      <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>Holo Scanlines</span>
                        <span className="text-sky-300">{Math.round(vfx.scanlines * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.0}
                        step={0.04}
                        value={vfx.scanlines}
                        onChange={(e) =>
                          setVfx((p) => ({ ...p, scanlines: Number(e.target.value) }))
                        }
                        className="w-full accent-sky-400"
                      />
                    </label>

                    <label className="block">
                      <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>Glitch Warp</span>
                        <span className="text-sky-300">{Math.round(vfx.glitch * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.0}
                        step={0.04}
                        value={vfx.glitch}
                        onChange={(e) => setVfx((p) => ({ ...p, glitch: Number(e.target.value) }))}
                        className="w-full accent-sky-400"
                      />
                    </label>
                  </div>
                </div>
              )}

              {inspectorTab === 'blender' && (
                <div className="space-y-3">
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-between text-[11px] text-emerald-200">
                    <span>Full-Scene Compiler Active</span>
                    <span className="font-mono text-emerald-300">{objects.length} nodes</span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBlenderEngine('CYCLES')}
                      className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                        blenderEngine === 'CYCLES'
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-[#101726] border-white/10 text-slate-400'
                      }`}
                    >
                      Cycles Raytrace
                    </button>
                    <button
                      type="button"
                      onClick={() => setBlenderEngine('BLENDER_EEVEE_NEXT')}
                      className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                        blenderEngine === 'BLENDER_EEVEE_NEXT'
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-[#101726] border-white/10 text-slate-400'
                      }`}
                    >
                      EEVEE Next GPU
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[10px] font-mono text-slate-400 block mb-1">
                        Resolution
                      </span>
                      <select
                        value={blenderRes}
                        onChange={(e) =>
                          setBlenderRes(e.target.value as '1280x720' | '1920x1080')
                        }
                        className="w-full px-2 py-1 rounded bg-[#070B12] border border-white/15 text-xs text-slate-100"
                      >
                        <option value="1280x720">1280x720 HD</option>
                        <option value="1920x1080">1920x1080 Full HD</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="text-[10px] font-mono text-slate-400 block mb-1">
                        Samples
                      </span>
                      <select
                        value={blenderSamples}
                        onChange={(e) => setBlenderSamples(Number(e.target.value) as 16 | 32 | 64)}
                        className="w-full px-2 py-1 rounded bg-[#070B12] border border-white/15 text-xs text-slate-100"
                      >
                        <option value={16}>16 (Fast)</option>
                        <option value={32}>32 (Studio)</option>
                        <option value={64}>64 (Clean)</option>
                      </select>
                    </label>
                  </div>

                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Transparent Alpha Film</span>
                    <input
                      type="checkbox"
                      checked={blenderTransparent}
                      onChange={(e) => setBlenderTransparent(e.target.checked)}
                      className="accent-sky-400"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                      <span>Camera Orbit Arc</span>
                      <span className="text-sky-300">{blenderOrbitDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={15}
                      value={blenderOrbitDeg}
                      onChange={(e) => setBlenderOrbitDeg(Number(e.target.value))}
                      className="w-full accent-sky-400"
                    />
                  </label>

                  <pre className="p-2 rounded-lg bg-[#070B12] border border-white/10 text-[10px] font-mono text-slate-300 max-h-44 overflow-auto leading-relaxed">
                    {generatedBlenderScript}
                  </pre>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyBlenderScript()}
                      className="px-2.5 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172034] border border-white/15 text-xs text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy .PY</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadBlenderScript}
                      className="px-2.5 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172034] border border-white/15 text-xs text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Save .PY</span>
                    </button>
                  </div>

                  {onQueueBlender && (
                    <button
                      type="button"
                      disabled={blenderQueueBusy}
                      onClick={() => void handleQueueBlenderJob()}
                      className="w-full px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>
                        {blenderQueueBusy ? 'Queueing Job...' : 'Queue Blender Cycles Job'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom 3D Keyframe Animation & Camera Rig Timeline */}
      <div className="border-t border-white/10 bg-[#090D16] px-3.5 py-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Playback Controls + Frame Counter */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{playing ? 'Pause' : 'Play 3D'}</span>
            </button>

            <button
              type="button"
              aria-label="Reset to frame 0"
              onClick={() => handleScrubFrame(0)}
              className="p-1.5 rounded-lg bg-[#101726] hover:bg-[#172034] border border-white/10 text-slate-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <span className="text-xs font-mono tabular-nums text-slate-200 px-2 py-1 rounded bg-[#0F1523] border border-white/10">
              F{String(currentFrame).padStart(3, '0')}/{TOTAL_STUDIO_FRAMES} ·{' '}
              {formatStudioTime(currentFrame)}
            </span>
          </div>

          {/* Camera Rig Motion Paths */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Camera Rig:
            </span>
            {(
              [
                { id: 'manual', label: 'Manual' },
                { id: 'turntable_360', label: '360° Turntable' },
                { id: 'crane_reveal', label: 'Crane Reveal' },
                { id: 'dolly_push', label: 'Dolly Push' },
              ] as const
            ).map((rig) => (
              <button
                key={rig.id}
                type="button"
                onClick={() => setCameraRigPath(rig.id)}
                className={`px-2 py-1 rounded text-[11px] border whitespace-nowrap ${
                  cameraRigPath === rig.id
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#101726] border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {rig.label}
              </button>
            ))}
          </div>

          {/* Object Keyframe Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSetKeyframe}
              className="px-2.5 py-1.5 rounded-lg bg-[#101726] hover:bg-[#172034] border border-amber-400/40 text-xs font-medium text-amber-300 flex items-center gap-1.5 whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Set Keyframe</span>
            </button>
            {hasKeyframeAtCurrent && (
              <button
                type="button"
                onClick={handleRemoveKeyframe}
                className="px-2 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-xs text-rose-300 whitespace-nowrap"
              >
                Delete Key
              </button>
            )}
          </div>
        </div>

        {/* Scrubber Track with Keyframe Diamonds */}
        <div className="relative pt-1">
          <div className="relative h-5 flex items-center">
            <input
              type="range"
              aria-label="3D animation keyframe scrubber"
              min={0}
              max={TOTAL_STUDIO_FRAMES}
              step={1}
              value={currentFrame}
              onChange={(e) => handleScrubFrame(Number(e.target.value))}
              className="w-full accent-sky-400 cursor-pointer relative z-10"
            />
          </div>
          {selectedObject.keyframes.length > 0 && (
            <div className="relative h-3 -mt-1 pointer-events-none">
              {selectedObject.keyframes.map((kf) => (
                <span
                  key={kf.frame}
                  style={{ left: `${(kf.frame / TOTAL_STUDIO_FRAMES) * 100}%` }}
                  className="absolute -translate-x-1/2 text-[10px] font-mono text-amber-400 leading-none"
                >
                  ◆
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

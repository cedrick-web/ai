import { Copy, ArrowDownToLine, Sparkles } from 'lucide-react';
import {
  DEFAULT_GPU_PARTICLE_CONFIG,
  GPU_PARTICLE_PRESETS,
  type GpuParticleConfig,
  type ParticleEmitterShape,
} from '../lib/threeParticles';
import {
  THREE_FINISH_SWATCHES,
  type ThreeMaterialFinish,
  type ThreeSceneParams,
} from '../lib/threeScenes';
import type {
  ArrayModifierMode,
  StudioShaderMode,
  SurfaceTextureKind,
} from '../lib/threeBuilder';
import type { StudioSceneObjectSpec } from '../lib/threePostFx';

interface ThreeObjectInspectorProps {
  selectedObject: StudioSceneObjectSpec;
  rigParams: ThreeSceneParams;
  onUpdateRigParams: (updater: (prev: ThreeSceneParams) => ThreeSceneParams) => void;
  onUpdateSelectedObject: (
    updater: (obj: StudioSceneObjectSpec) => StudioSceneObjectSpec,
  ) => void;
  onDuplicateObject: (id: string) => void;
  onSnapToGround: (id: string) => void;
}

export function ThreeObjectInspector({
  selectedObject,
  rigParams,
  onUpdateRigParams,
  onUpdateSelectedObject,
  onDuplicateObject,
  onSnapToGround,
}: ThreeObjectInspectorProps) {
  const shaderModes: Array<{ id: StudioShaderMode; label: string }> = [
    { id: 'pbr', label: 'PBR' },
    { id: 'hologram', label: 'Holo' },
    { id: 'glass', label: 'Glass' },
    { id: 'toon', label: 'Toon' },
    { id: 'wire_glow', label: 'Wire' },
  ];

  const surfaceTextures: Array<{ id: SurfaceTextureKind; label: string }> = [
    { id: 'solid', label: 'Solid' },
    { id: 'grid', label: 'Grid' },
    { id: 'brushed', label: 'Brushed' },
    { id: 'carbon', label: 'Carbon' },
    { id: 'checker', label: 'Checker' },
  ];

  return (
    <div className="space-y-3">
      {/* Identity & Quick Object Actions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Selected Node
          </span>
          <div className="flex items-center gap-1">
            {selectedObject.kind !== 'hero_rig' && (
              <button
                type="button"
                title="Duplicate Object (Shift+D)"
                onClick={() => onDuplicateObject(selectedObject.id)}
                className="px-2 py-0.5 rounded bg-[#101726] hover:bg-[#172136] border border-white/15 text-[10px] text-slate-200 flex items-center gap-1"
              >
                <Copy className="w-2.5 h-2.5 text-sky-400" />
                <span>Clone</span>
              </button>
            )}
            <button
              type="button"
              title="Snap bottom flush to floor (Y=0)"
              onClick={() => onSnapToGround(selectedObject.id)}
              className="px-2 py-0.5 rounded bg-[#101726] hover:bg-[#172136] border border-white/15 text-[10px] text-slate-200 flex items-center gap-1"
            >
              <ArrowDownToLine className="w-2.5 h-2.5 text-emerald-400" />
              <span>Ground</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSelectedObject((o) => ({
                  ...o,
                  position: { x: 0, y: 0, z: 0 },
                  rotation: { x: 0, y: 0, z: 0 },
                  scale: 1,
                }))
              }
              className="px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-sky-300"
            >
              Reset
            </button>
          </div>
        </div>

        <input
          type="text"
          aria-label="Object Name"
          value={selectedObject.name}
          onChange={(e) =>
            onUpdateSelectedObject((o) => ({ ...o, name: e.target.value.slice(0, 48) }))
          }
          className="w-full px-2.5 py-1 rounded-lg bg-[#070B12] border border-white/15 text-xs font-medium text-slate-100"
        />

        {selectedObject.kind === 'text_3d' && (
          <label className="block">
            <span className="text-[10px] font-mono text-sky-300 block mb-0.5">
              3D Text Content
            </span>
            <input
              type="text"
              aria-label="3D Text Content"
              value={selectedObject.customText ?? selectedObject.name}
              onChange={(e) =>
                onUpdateSelectedObject((o) => ({ ...o, customText: e.target.value.slice(0, 32) }))
              }
              className="w-full px-2.5 py-1 rounded bg-[#070B12] border border-sky-400/35 text-xs text-slate-100"
            />
          </label>
        )}

        {/* Position XYZ */}
        <div className="grid grid-cols-3 gap-1.5">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <label key={axis} className="block">
              <span className="text-[10px] font-mono text-slate-400 uppercase block mb-0.5">
                Pos {axis}
              </span>
              <input
                type="number"
                step={0.1}
                value={selectedObject.position[axis]}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  onUpdateSelectedObject((o) => ({
                    ...o,
                    position: { ...o.position, [axis]: val },
                  }));
                }}
                className="w-full px-2 py-1 rounded bg-[#070B12] border border-white/15 text-xs font-mono tabular-nums text-slate-100"
              />
            </label>
          ))}
        </div>

        {/* Yaw + Uniform Scale */}
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-0.5 tabular-nums">
              <span>Yaw (Y)</span>
              <span className="text-sky-300">
                {Math.round((selectedObject.rotation.y * 180) / Math.PI)}°
              </span>
            </div>
            <input
              type="range"
              min={-3.14}
              max={3.14}
              step={0.05}
              value={selectedObject.rotation.y}
              onChange={(e) => {
                const val = Number(e.target.value);
                onUpdateSelectedObject((o) => ({
                  ...o,
                  rotation: { ...o.rotation, y: val },
                }));
              }}
              className="w-full accent-sky-400"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-0.5 tabular-nums">
              <span>Scale</span>
              <span className="text-sky-300">{selectedObject.scale.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={2.8}
              step={0.05}
              value={selectedObject.scale}
              onChange={(e) => {
                const val = Number(e.target.value);
                onUpdateSelectedObject((o) => ({ ...o, scale: val }));
              }}
              className="w-full accent-sky-400"
            />
          </label>
        </div>
      </div>

      {/* Mode-Specific Controls */}
      {selectedObject.kind === 'hero_rig' ? (
        <div className="space-y-3 pt-2 border-t border-white/10">
          <label className="block">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
              3D Title Plate
            </span>
            <input
              type="text"
              value={rigParams.titleText}
              onChange={(e) =>
                onUpdateRigParams((p) => ({ ...p, titleText: e.target.value }))
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#070B12] border border-white/15 text-xs text-slate-100"
            />
          </label>

          <div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block mb-1.5">
              PBR Material Finish
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {THREE_FINISH_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() =>
                    onUpdateRigParams((p) => ({ ...p, finish: sw.id as ThreeMaterialFinish }))
                  }
                  className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1.5 ${
                    rigParams.finish === sw.id
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#101726] border-white/10 text-slate-300'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-sm border border-white/30 shrink-0"
                    style={{ backgroundColor: sw.hex }}
                  />
                  <span className="truncate">{sw.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="color"
                value={rigParams.accentHex}
                onChange={(e) =>
                  onUpdateRigParams((p) => ({ ...p, accentHex: e.target.value }))
                }
                className="w-7 h-6 rounded bg-[#070B12] border border-white/15"
              />
              <span>Accent Glow</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rigParams.autoOrbit}
                onChange={(e) =>
                  onUpdateRigParams((p) => ({ ...p, autoOrbit: e.target.checked }))
                }
                className="accent-sky-400"
              />
              <span>Auto-Spin</span>
            </label>
          </div>

          <label className="block">
            <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums mb-1">
              <span>Explode Assembly</span>
              <span className="text-sky-300">{Math.round(rigParams.explode * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={rigParams.explode}
              onChange={(e) =>
                onUpdateRigParams((p) => ({ ...p, explode: Number(e.target.value) }))
              }
              className="w-full accent-sky-400"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums mb-1">
              <span>Part Spin Speed</span>
              <span className="text-sky-300">{rigParams.speed.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0}
              max={2.5}
              step={0.1}
              value={rigParams.speed}
              onChange={(e) =>
                onUpdateRigParams((p) => ({ ...p, speed: Number(e.target.value) }))
              }
              className="w-full accent-sky-400"
            />
          </label>
        </div>
      ) : selectedObject.kind === 'gpu_particles' ? (
        (() => {
          const pCfg: GpuParticleConfig =
            selectedObject.particleConfig ?? DEFAULT_GPU_PARTICLE_CONFIG;
          const updateParticleCfg = (patch: Partial<GpuParticleConfig>) => {
            onUpdateSelectedObject((o) => ({
              ...o,
              particleConfig: {
                ...(o.particleConfig ?? DEFAULT_GPU_PARTICLE_CONFIG),
                ...patch,
              },
            }));
          };

          return (
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-amber-300 block mb-1">
                  GPU Particle Presets
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {GPU_PARTICLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateSelectedObject((o) => ({
                          ...o,
                          name: preset.label,
                          colorHex: preset.config.colorStartHex,
                          particleConfig: { ...preset.config },
                        }))
                      }
                      className={`px-2 py-1 rounded border text-[11px] text-left truncate ${
                        pCfg.presetId === preset.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-medium'
                          : 'bg-[#101726] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
                  Emitter Shape
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: 'fountain', label: 'Fountain' },
                      { id: 'vortex_ring', label: 'Vortex Ring' },
                      { id: 'sphere_burst', label: 'Sphere Burst' },
                      { id: 'galaxy_spiral', label: 'Galaxy Spiral' },
                    ] as Array<{ id: ParticleEmitterShape; label: string }>
                  ).map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => updateParticleCfg({ shape: sh.id })}
                      className={`px-2 py-1 rounded border text-[11px] ${
                        pCfg.shape === sh.id
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                          : 'bg-[#101726] border-white/10 text-slate-300'
                      }`}
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                  <span>Particle Count</span>
                  <span className="text-amber-300">{pCfg.count.toLocaleString()}</span>
                </div>
                <input
                  type="range"
                  min={500}
                  max={12000}
                  step={500}
                  value={pCfg.count}
                  onChange={(e) => updateParticleCfg({ count: Number(e.target.value) })}
                  className="w-full accent-amber-400"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                    <span>Gravity</span>
                    <span className="text-amber-300">{pCfg.gravity.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={-9.8}
                    max={6.0}
                    step={0.2}
                    value={pCfg.gravity}
                    onChange={(e) => updateParticleCfg({ gravity: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                    <span>Turbulence</span>
                    <span className="text-amber-300">{pCfg.turbulence.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.5}
                    step={0.05}
                    value={pCfg.turbulence}
                    onChange={(e) => updateParticleCfg({ turbulence: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col items-center gap-1 text-[10px] text-slate-400">
                  <input
                    type="color"
                    value={pCfg.colorStartHex}
                    onChange={(e) => updateParticleCfg({ colorStartHex: e.target.value })}
                    className="w-full h-7 rounded bg-[#070B12] border border-white/15"
                  />
                  <span>Start</span>
                </label>
                <label className="flex flex-col items-center gap-1 text-[10px] text-slate-400">
                  <input
                    type="color"
                    value={pCfg.colorMidHex}
                    onChange={(e) => updateParticleCfg({ colorMidHex: e.target.value })}
                    className="w-full h-7 rounded bg-[#070B12] border border-white/15"
                  />
                  <span>Mid</span>
                </label>
                <label className="flex flex-col items-center gap-1 text-[10px] text-slate-400">
                  <input
                    type="color"
                    value={pCfg.colorEndHex}
                    onChange={(e) => updateParticleCfg({ colorEndHex: e.target.value })}
                    className="w-full h-7 rounded bg-[#070B12] border border-white/15"
                  />
                  <span>End</span>
                </label>
              </div>
            </div>
          );
        })()
      ) : (
        <div className="space-y-3 pt-2 border-t border-white/10">
          {/* AI Composite Part Summary */}
          {selectedObject.kind === 'ai_composite' && selectedObject.aiBlueprint && (
            <div className="p-2 rounded-lg bg-sky-500/10 border border-sky-400/25 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-sky-200">
                <span className="flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-sky-400" />
                  AI Assembly ({selectedObject.aiBlueprint.parts.length} parts)
                </span>
                <span className="text-[10px] font-mono text-sky-300">
                  {selectedObject.aiBlueprint.category}
                </span>
              </div>
              <p className="text-[10px] text-slate-300 leading-snug">
                {selectedObject.aiBlueprint.summary}
              </p>
            </div>
          )}

          {/* Shader Pipeline */}
          {selectedObject.kind !== 'scene_light' && selectedObject.kind !== 'imported_model' && (
            <>
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
                  Shader Pipeline
                </span>
                <div className="grid grid-cols-5 gap-1 bg-[#070B12] border border-white/15 rounded-md p-0.5 text-[10px]">
                  {shaderModes.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateSelectedObject((o) => ({ ...o, shaderMode: m.id }))}
                      className={`py-1 rounded font-medium ${
                        selectedObject.shaderMode === m.id
                          ? 'bg-sky-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Procedural Texture Map */}
              {selectedObject.shaderMode === 'pbr' && (
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
                    Procedural Surface Map
                  </span>
                  <div className="grid grid-cols-5 gap-1">
                    {surfaceTextures.map((tex) => (
                      <button
                        key={tex.id}
                        type="button"
                        onClick={() =>
                          onUpdateSelectedObject((o) => ({ ...o, surfaceTexture: tex.id }))
                        }
                        className={`py-1 rounded border text-[10px] ${
                          (selectedObject.surfaceTexture ?? 'solid') === tex.id
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#101726] border-white/10 text-slate-400'
                        }`}
                      >
                        {tex.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Color + Surface Flags */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="color"
                value={selectedObject.colorHex}
                onChange={(e) =>
                  onUpdateSelectedObject((o) => ({ ...o, colorHex: e.target.value }))
                }
                className="w-7 h-6 rounded bg-[#070B12] border border-white/15"
              />
              <span>{selectedObject.kind === 'scene_light' ? 'Light Color' : 'Albedo'}</span>
            </label>

            {selectedObject.kind !== 'scene_light' && (
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedObject.flatShading)}
                    onChange={(e) =>
                      onUpdateSelectedObject((o) => ({ ...o, flatShading: e.target.checked }))
                    }
                    className="accent-sky-400"
                  />
                  <span>Flat</span>
                </label>
                <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedObject.wireframe}
                    onChange={(e) =>
                      onUpdateSelectedObject((o) => ({ ...o, wireframe: e.target.checked }))
                    }
                    className="accent-sky-400"
                  />
                  <span>Wire</span>
                </label>
              </div>
            )}
          </div>

          {/* PBR Sliders */}
          {(selectedObject.shaderMode === 'pbr' || selectedObject.kind === 'scene_light') && (
            <>
              {selectedObject.kind !== 'scene_light' && (
                <>
                  <label className="block">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                      <span>Metalness</span>
                      <span className="text-sky-300">{selectedObject.metalness.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={selectedObject.metalness}
                      onChange={(e) =>
                        onUpdateSelectedObject((o) => ({ ...o, metalness: Number(e.target.value) }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                      <span>Roughness</span>
                      <span className="text-sky-300">{selectedObject.roughness.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={selectedObject.roughness}
                      onChange={(e) =>
                        onUpdateSelectedObject((o) => ({ ...o, roughness: Number(e.target.value) }))
                      }
                      className="w-full accent-sky-400"
                    />
                  </label>
                </>
              )}

              <label className="block">
                <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                  <span>{selectedObject.kind === 'scene_light' ? 'Light Power' : 'Emissive Glow'}</span>
                  <span className="text-sky-300">{selectedObject.emissiveIntensity.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.05}
                  value={selectedObject.emissiveIntensity}
                  onChange={(e) =>
                    onUpdateSelectedObject((o) => ({
                      ...o,
                      emissiveIntensity: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-sky-400"
                />
              </label>
            </>
          )}

          {/* Blender-Style Modifiers: Mirror X + Linear / Radial Array Cloner */}
          {selectedObject.kind !== 'imported_model' && (
            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Modifiers (Array &amp; Mirror)
                </span>
                <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedObject.mirrorX)}
                    onChange={(e) =>
                      onUpdateSelectedObject((o) => ({ ...o, mirrorX: e.target.checked }))
                    }
                    className="accent-sky-400"
                  />
                  <span>Mirror X</span>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'none', label: 'Single' },
                    { id: 'linear', label: 'Linear Array' },
                    { id: 'radial', label: 'Radial Ring' },
                  ] as Array<{ id: ArrayModifierMode; label: string }>
                ).map((am) => (
                  <button
                    key={am.id}
                    type="button"
                    onClick={() =>
                      onUpdateSelectedObject((o) => ({
                        ...o,
                        arrayMode: am.id,
                        arrayCount: am.id === 'none' ? 1 : Math.max(3, o.arrayCount ?? 4),
                        arraySpacing: o.arraySpacing ?? 1.4,
                      }))
                    }
                    className={`py-1 rounded border text-[10px] font-medium ${
                      (selectedObject.arrayMode ?? 'none') === am.id
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-[#101726] border-white/10 text-slate-400'
                    }`}
                  >
                    {am.label}
                  </button>
                ))}
              </div>

              {(selectedObject.arrayMode ?? 'none') !== 'none' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                      <span>Copies</span>
                      <span className="text-emerald-300">{selectedObject.arrayCount ?? 4}</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={12}
                      step={1}
                      value={selectedObject.arrayCount ?? 4}
                      onChange={(e) =>
                        onUpdateSelectedObject((o) => ({
                          ...o,
                          arrayCount: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-emerald-400"
                    />
                  </label>
                  <label className="block">
                    <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                      <span>{selectedObject.arrayMode === 'radial' ? 'Radius' : 'Spacing'}</span>
                      <span className="text-emerald-300">
                        {(selectedObject.arraySpacing ?? 1.4).toFixed(1)}m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={3.5}
                      step={0.1}
                      value={selectedObject.arraySpacing ?? 1.4}
                      onChange={(e) =>
                        onUpdateSelectedObject((o) => ({
                          ...o,
                          arraySpacing: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-emerald-400"
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

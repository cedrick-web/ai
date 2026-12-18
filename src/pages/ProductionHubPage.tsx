import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Cpu,
  Film,
  GitBranch,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { StudioShell } from '../components/StudioShell';
import { api } from '../lib/api';
import { resolveActiveProjectId } from '../lib/studioNavigation';
import { COLOR_LUT_PRESETS } from '../lib/timeline';
import { runWorkflowPipelineEndToEnd } from '../lib/workflowRunner';
import {
  BUILTIN_WORKFLOW_TEMPLATES,
  DEFAULT_PRODUCTION_BIBLE,
  DEFAULT_SYSTEM_RULES,
  WORKFLOW_NODE_CATALOG,
  normalizeProductionBible,
  resolveWorkflowExecutionOrder,
  type BibleCharacterProfile,
  type ProductionBible,
  type SystemTransitionType,
  type WorkflowNode,
  type WorkflowNodeKind,
  type WorkflowPipeline,
} from '../lib/workflows';
import { useAuthStore } from '../stores/authStore';
import { useStudioContextStore } from '../stores/studioContextStore';
import type {
  AiDirectorResponse,
  MediaAssetRecord,
  ProjectRecord,
} from '../types/studio';

type HubTab = 'workflows' | 'bible' | 'rules';

function createId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function ProductionHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const capabilities = useAuthStore((s) => s.capabilities);
  const urlProjectId = searchParams.get('projectId') || '';
  const {
    activeProjectId: storedProjectId,
    setActiveProjectId,
    syncProjects,
    upsertProject,
  } = useStudioContextStore();

  const requestedTab = searchParams.get('tab');
  const [tab, setTab] = useState<HubTab>(
    requestedTab === 'bible' || requestedTab === 'rules' ? requestedTab : 'workflows',
  );

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState(urlProjectId || storedProjectId);
  const [assets, setAssets] = useState<MediaAssetRecord[]>([]);

  // Workflows State
  const [pipelines, setPipelines] = useState<WorkflowPipeline[]>(BUILTIN_WORKFLOW_TEMPLATES);
  const [activePipelineId, setActivePipelineId] = useState<string>(BUILTIN_WORKFLOW_TEMPLATES[0].id);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(BUILTIN_WORKFLOW_TEMPLATES[0].nodes[0].id);
  const [savingWorkflows, setSavingWorkflows] = useState(false);
  const [wfNotice, setWfNotice] = useState<string | null>(null);
  const [wfError, setWfError] = useState<string | null>(null);

  // Workflow Execution State
  const [runningPipeline, setRunningPipeline] = useState(false);
  const [nodeRunStates, setNodeRunStates] = useState<Record<string, 'idle' | 'running' | 'done' | 'error'>>({});
  const [runLog, setRunLog] = useState<string[]>([]);
  const [lastDirectorPlan, setLastDirectorPlan] = useState<AiDirectorResponse | null>(null);

  // Continuity Bible + System Rules State
  const [bible, setBible] = useState<ProductionBible>(() => normalizeProductionBible(DEFAULT_PRODUCTION_BIBLE));
  const [savingBible, setSavingBible] = useState(false);
  const [bibleNotice, setBibleNotice] = useState<string | null>(null);
  const [newCharName, setNewCharName] = useState('');
  const [newCharRole, setNewCharRole] = useState<BibleCharacterProfile['role']>('lead');
  const [newCharAppearance, setNewCharAppearance] = useState('');
  const [newCharWardrobe, setNewCharWardrobe] = useState('');

  // Engine Telemetry
  const [usageCount, setUsageCount] = useState<number>(0);

  useEffect(() => {
    const loadAll = async () => {
      try {
        const [projRes, assetRes, wfRes, bibleRes, usageRes] = await Promise.all([
          api.listProjects('active'),
          api.listAssets(undefined, { limit: 60 }),
          api.getWorkflows(),
          api.getBible(),
          api.getUsageEvents().catch(() => ({ events: [] })),
        ]);
        setProjects(projRes.projects);
        const resolved = syncProjects(projRes.projects, urlProjectId || storedProjectId);
        if (resolved) setSelectedProjectId(resolved);
        setAssets(assetRes.assets);
        if (wfRes.pipelines.length > 0) {
          setPipelines(wfRes.pipelines);
          setActivePipelineId(wfRes.pipelines[0].id);
          setSelectedNodeId(wfRes.pipelines[0].nodes[0]?.id || '');
        }
        setBible(normalizeProductionBible(bibleRes.bible));
        setUsageCount(usageRes.events.length);
      } catch (err) {
        setWfError(err instanceof Error ? err.message : 'Failed to load Production Hub');
      }
    };
    void loadAll();
  }, []);

  useEffect(() => {
    if (!urlProjectId || projects.length === 0) return;
    const valid = resolveActiveProjectId(urlProjectId, selectedProjectId, projects);
    if (valid && valid !== selectedProjectId) {
      setSelectedProjectId(valid);
    }
  }, [urlProjectId, projects]);

  const handleSelectProject = (nextId: string) => {
    setSelectedProjectId(nextId);
    setActiveProjectId(nextId);
    const nextParams = new URLSearchParams(searchParams);
    if (nextId) nextParams.set('projectId', nextId);
    else nextParams.delete('projectId');
    setSearchParams(nextParams, { replace: true });
  };

  const switchTab = (next: HubTab) => {
    setTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', next);
    if (selectedProjectId) nextParams.set('projectId', selectedProjectId);
    setSearchParams(nextParams, { replace: true });
  };

  const activePipeline = useMemo(
    () => pipelines.find((p) => p.id === activePipelineId) || pipelines[0],
    [pipelines, activePipelineId],
  );

  const selectedNode = useMemo(
    () => activePipeline?.nodes.find((n) => n.id === selectedNodeId) || activePipeline?.nodes[0] || null,
    [activePipeline, selectedNodeId],
  );

  const dagValidation = useMemo(
    () => (activePipeline ? resolveWorkflowExecutionOrder(activePipeline) : { valid: true, orderedNodes: [] }),
    [activePipeline],
  );

  const rules = bible.systemRules ?? DEFAULT_SYSTEM_RULES;

  const updateSystemRule = <K extends keyof typeof DEFAULT_SYSTEM_RULES>(
    key: K,
    value: (typeof DEFAULT_SYSTEM_RULES)[K],
  ) => {
    setBible((prev) => ({
      ...prev,
      systemRules: {
        ...DEFAULT_SYSTEM_RULES,
        ...(prev.systemRules ?? {}),
        [key]: value,
      },
      updatedAt: new Date().toISOString(),
    }));
  };

  const updateActivePipeline = (updater: (p: WorkflowPipeline) => WorkflowPipeline) => {
    if (!activePipeline) return;
    setPipelines((prev) =>
      prev.map((p) =>
        p.id === activePipeline.id
          ? { ...updater(p), updatedAt: new Date().toISOString() }
          : p,
      ),
    );
  };

  const updateSelectedNodeConfig = (key: string, value: string | number | boolean) => {
    if (!selectedNode) return;
    updateActivePipeline((p) => ({
      ...p,
      nodes: p.nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, config: { ...n.config, [key]: value } } : n,
      ),
    }));
  };

  const handleToggleNodeEnabled = (nodeId: string) => {
    updateActivePipeline((p) => ({
      ...p,
      nodes: p.nodes.map((n) => (n.id === nodeId ? { ...n, enabled: !n.enabled } : n)),
    }));
  };

  const handleAddNode = (kind: WorkflowNodeKind) => {
    if (!activePipeline) return;
    const spec = WORKFLOW_NODE_CATALOG.find((c) => c.kind === kind);
    if (!spec) return;
    const lastNode = activePipeline.nodes[activePipeline.nodes.length - 1];
    const newNode: WorkflowNode = {
      id: createId('node'),
      kind,
      title: `${activePipeline.nodes.length + 1}. ${spec.title}`,
      subtitle: spec.subtitle,
      x: lastNode ? Math.min(720, lastNode.x + 240) : 60,
      y: lastNode ? (lastNode.x > 520 ? lastNode.y + 160 : lastNode.y) : 60,
      enabled: true,
      config: { ...spec.defaultConfig },
    };
    const nextEdge = lastNode
      ? [{ id: createId('edge'), fromNodeId: lastNode.id, toNodeId: newNode.id }]
      : [];
    updateActivePipeline((p) => ({
      ...p,
      nodes: [...p.nodes, newNode],
      edges: [...p.edges, ...nextEdge],
    }));
    setSelectedNodeId(newNode.id);
  };

  const handleSaveWorkflows = async () => {
    setSavingWorkflows(true);
    setWfError(null);
    setWfNotice(null);
    try {
      const res = await api.saveWorkflows(pipelines);
      setPipelines(res.pipelines);
      setWfNotice('Saved workflow pipelines — now available in Timeline Editor, Dashboard, and Automation Rules.');
    } catch (err) {
      setWfError(err instanceof Error ? err.message : 'Failed to save workflow pipelines');
    } finally {
      setSavingWorkflows(false);
    }
  };

  const handleDuplicateTemplate = () => {
    if (!activePipeline) return;
    const copy: WorkflowPipeline = {
      ...activePipeline,
      id: createId('wf'),
      name: `${activePipeline.name} (Custom)`,
      updatedAt: new Date().toISOString(),
    };
    setPipelines((prev) => [copy, ...prev]);
    setActivePipelineId(copy.id);
    setWfNotice(`Cloned workflow "${copy.name}".`);
  };

  const handleRunPipeline = async (openEditorAfter = false) => {
    if (!activePipeline || !dagValidation.valid) return;
    setRunningPipeline(true);
    setWfError(null);
    setWfNotice(null);
    setRunLog([]);
    setNodeRunStates({});

    try {
      const result = await runWorkflowPipelineEndToEnd({
        pipeline: activePipeline,
        bible,
        targetProjectId: selectedProjectId || null,
        onLog: (msg) =>
          setRunLog((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]),
        onNodeState: (nodeId, state) =>
          setNodeRunStates((prev) => ({ ...prev, [nodeId]: state })),
        onAssetCreated: (asset) =>
          setAssets((prev) => [asset, ...prev.filter((a) => a.id !== asset.id)]),
        onDirectorPlan: (plan) => setLastDirectorPlan(plan),
        onProjectCreated: (proj) => {
          setProjects((prev) => [proj, ...prev]);
          upsertProject(proj);
          setSelectedProjectId(proj.id);
        },
      });

      upsertProject(result.project);
      setSelectedProjectId(result.projectId);
      setWfNotice(
        `Workflow "${activePipeline.name}" executed cleanly into "${result.project.name}" (${result.producedAssets.length} assets generated).`,
      );
      if (openEditorAfter) {
        navigate(`/editor/${result.projectId}`);
      }
    } catch (err) {
      setWfError(err instanceof Error ? err.message : 'Pipeline execution stopped');
    } finally {
      setRunningPipeline(false);
    }
  };

  // Bible handlers
  const handleAddCharacter = () => {
    if (!newCharName.trim()) return;
    const item: BibleCharacterProfile = {
      id: createId('char'),
      name: newCharName.trim(),
      role: newCharRole,
      appearancePrompt:
        newCharAppearance.trim() || 'Photorealistic subject with consistent lighting and skin tone',
      wardrobeOrFinish: newCharWardrobe.trim() || 'Clean studio attire',
      cameraGuidance: 'Steady medium close-up framing with natural eye contact',
      referenceAssetIds: [],
      updatedAt: new Date().toISOString(),
    };
    setBible((prev) => ({
      ...prev,
      characters: [...prev.characters, item],
      systemRules: {
        ...DEFAULT_SYSTEM_RULES,
        ...(prev.systemRules ?? {}),
        activeCharacterId: prev.systemRules?.activeCharacterId || item.id,
      },
      updatedAt: new Date().toISOString(),
    }));
    setNewCharName('');
    setNewCharAppearance('');
    setNewCharWardrobe('');
  };

  const handleSaveBible = async () => {
    setSavingBible(true);
    setBibleNotice(null);
    setWfError(null);
    try {
      const res = await api.saveBible(bible);
      setBible(normalizeProductionBible(res.bible));
      setBibleNotice(
        'Saved Continuity Bible, Brand Kit & System Rules — active across AI Director, NLE Editor, 3D Stage & Color Suite.',
      );
    } catch (err) {
      setWfError(err instanceof Error ? err.message : 'Failed to save Bible');
    } finally {
      setSavingBible(false);
    }
  };

  const activeSubject = bible.characters.find((c) => c.id === rules.activeCharacterId) || null;

  return (
    <StudioShell
      title="Workflow Pipelines & System Continuity"
      subtitle="Executable production DAGs, live Continuity Bible & Brand Kit enforcement across AI, Editor, 3D & Color"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Target project"
            value={selectedProjectId}
            onChange={(e) => handleSelectProject(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-200 max-w-48"
          >
            <option value="">Auto-Create New Project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {selectedProjectId && (
            <Link
              to={`/editor/${selectedProjectId}`}
              className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Open Timeline</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="inline-flex p-1 rounded-xl bg-[#101522] border border-white/10 gap-1">
            <button
              type="button"
              onClick={() => switchTab('workflows')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                tab === 'workflows' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Workflow Pipelines</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('bible')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                tab === 'bible' ? 'bg-indigo-500/20 text-indigo-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Continuity Bible &amp; Brand Kit</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('rules')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                tab === 'rules' ? 'bg-emerald-500/20 text-emerald-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>System Rules &amp; Dispatch</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full border border-white/25"
                style={{ backgroundColor: bible.brandKit.primaryHex }}
              />
              <span className="text-slate-200">{bible.brandKit.brandName}</span>
            </span>
            <span>·</span>
            <span className={rules.autoApplyToAi ? 'text-emerald-400' : 'text-amber-300'}>
              {rules.autoApplyToAi ? 'Global Lock ON' : 'Global Lock Paused'}
            </span>
          </div>
        </div>

        {wfError && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {wfError}
          </div>
        )}
        {wfNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-emerald-200 flex items-center justify-between gap-4">
            <span>{wfNotice}</span>
            {selectedProjectId && (
              <button
                type="button"
                onClick={() => navigate(`/editor/${selectedProjectId}`)}
                className="px-3 py-1 rounded bg-emerald-400 text-slate-950 font-semibold text-[11px] whitespace-nowrap"
              >
                Review in NLE Timeline →
              </button>
            )}
          </div>
        )}

        {/* TAB 1: NODE WORKFLOW DAG STUDIO */}
        {tab === 'workflows' && activePipeline && (
          <div className="space-y-6">
            {/* Template Selector & Runner Controls */}
            <div className="rounded-xl bg-[#101522] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <select
                  aria-label="Select workflow pipeline"
                  value={activePipeline.id}
                  onChange={(e) => {
                    const next = pipelines.find((p) => p.id === e.target.value);
                    if (next) {
                      setActivePipelineId(next.id);
                      setSelectedNodeId(next.nodes[0]?.id || '');
                    }
                  }}
                  className="px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs font-medium text-slate-100"
                >
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-slate-400 truncate max-w-md">{activePipeline.description}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDuplicateTemplate}
                  className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 whitespace-nowrap"
                >
                  Clone Template
                </button>
                <button
                  type="button"
                  disabled={savingWorkflows}
                  onClick={() => void handleSaveWorkflows()}
                  className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-100 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5 text-sky-400" />
                  <span>{savingWorkflows ? 'Saving...' : 'Save Workflows'}</span>
                </button>
                <button
                  type="button"
                  disabled={runningPipeline || !dagValidation.valid}
                  onClick={() => void handleRunPipeline(false)}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{runningPipeline ? 'Executing Pipeline...' : 'Run Pipeline'}</span>
                </button>
                <button
                  type="button"
                  disabled={runningPipeline || !dagValidation.valid}
                  onClick={() => void handleRunPipeline(true)}
                  className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Run &amp; Open Editor</span>
                </button>
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-5">
              {/* Visual DAG Graph Canvas */}
              <div className="lg:col-span-8 rounded-xl bg-[#0D121D] border border-white/10 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">
                      Executable Production Graph ({activePipeline.nodes.length} nodes · {activePipeline.edges.length} edges)
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      {dagValidation.valid
                        ? `Execution Order: ${dagValidation.orderedNodes.map((n) => n.title.split('.')[0]).join(' → ')}`
                        : dagValidation.error}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Add workflow node"
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          handleAddNode(e.target.value as WorkflowNodeKind);
                          e.target.value = '';
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-sky-300"
                    >
                      <option value="" disabled>
                        + Add Pipeline Node...
                      </option>
                      {WORKFLOW_NODE_CATALOG.map((item) => (
                        <option key={item.kind} value={item.kind}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Connected Node Cards Grid */}
                <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {activePipeline.nodes.map((node, index) => {
                    const isSelected = selectedNode?.id === node.id;
                    const runState = nodeRunStates[node.id] || 'idle';
                    return (
                      <div
                        key={node.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedNodeId(node.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedNodeId(node.id);
                          }
                        }}
                        className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer space-y-2 ${
                          isSelected
                            ? 'bg-[#161F33] border-sky-400/60'
                            : 'bg-[#0A0D14] border-white/10 hover:border-white/25'
                        } ${!node.enabled ? 'opacity-50' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-sky-400 tabular-nums">
                            STEP {String(index + 1).padStart(2, '0')}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {runState === 'running' && (
                              <RefreshCw className="w-3.5 h-3.5 text-amber-300 animate-spin" />
                            )}
                            {runState === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                            {runState === 'error' && <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleNodeEnabled(node.id);
                              }}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                node.enabled
                                  ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                                  : 'bg-white/5 border-white/10 text-slate-400'
                              }`}
                            >
                              {node.enabled ? 'ON' : 'SKIP'}
                            </button>
                          </div>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-100 truncate">{node.title}</p>
                          <p className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">{node.subtitle}</p>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate pt-1 border-t border-white/5">
                          {Object.entries(node.config)
                            .slice(0, 2)
                            .map(([k, v]) => `${k}: ${String(v).slice(0, 22)}`)
                            .join(' · ')}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Live Execution Log */}
                {runLog.length > 0 && (
                  <div className="p-3.5 rounded-lg bg-[#080B12] border border-white/10 space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-300">
                      Pipeline Execution Log {lastDirectorPlan ? `· ${lastDirectorPlan.conceptTitle}` : ''}
                    </p>
                    <div className="max-h-40 overflow-y-auto space-y-1 font-mono text-[11px] text-slate-400">
                      {runLog.map((line, i) => (
                        <p key={i}>{line}</p>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Selected Node Parameter Inspector */}
              <div className="lg:col-span-4 rounded-xl bg-[#101522] border border-white/10 p-4 space-y-4">
                {selectedNode ? (
                  <>
                    <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-sky-400">
                          Node Inspector
                        </span>
                        <h3 className="text-sm font-semibold text-slate-100">{selectedNode.title}</h3>
                      </div>
                      {activePipeline.nodes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const remaining = activePipeline.nodes.filter((n) => n.id !== selectedNode.id);
                            updateActivePipeline((p) => ({
                              ...p,
                              nodes: remaining,
                              edges: p.edges.filter(
                                (e) => e.fromNodeId !== selectedNode.id && e.toNodeId !== selectedNode.id,
                              ),
                            }));
                            setSelectedNodeId(remaining[0]?.id || '');
                          }}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                          title="Remove node"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-3">
                      {selectedNode.kind === 'concept_brief' && (
                        <>
                          <label className="block space-y-1">
                            <span className="text-xs text-slate-400">Creative Concept / Prompt</span>
                            <textarea
                              rows={4}
                              value={String(selectedNode.config.concept || '')}
                              onChange={(e) => updateSelectedNodeConfig('concept', e.target.value)}
                              className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                            />
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block space-y-1">
                              <span className="text-xs text-slate-400">Duration (s)</span>
                              <input
                                type="number"
                                min={5}
                                max={60}
                                value={Number(selectedNode.config.durationSeconds || 12)}
                                onChange={(e) =>
                                  updateSelectedNodeConfig('durationSeconds', Number(e.target.value) || 12)
                                }
                                className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-xs text-slate-400">Aspect</span>
                              <select
                                value={String(selectedNode.config.aspectRatio || '16:9')}
                                onChange={(e) => updateSelectedNodeConfig('aspectRatio', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs"
                              >
                                <option value="16:9">16:9 Widescreen</option>
                                <option value="9:16">9:16 Vertical</option>
                                <option value="1:1">1:1 Square</option>
                              </select>
                            </label>
                          </div>
                        </>
                      )}

                      {selectedNode.kind === 'continuity_bible' && (
                        <>
                          <label className="block space-y-1">
                            <span className="text-xs text-slate-400">Cast / Product Subject Lock</span>
                            <select
                              value={String(selectedNode.config.characterId || '')}
                              onChange={(e) => updateSelectedNodeConfig('characterId', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                            >
                              <option value="">Use System Active Subject ({activeSubject?.name || 'None'})</option>
                              {bible.characters.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.role})
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-2 text-xs text-slate-300">
                            <input
                              type="checkbox"
                              checked={selectedNode.config.applyBrandKit !== false}
                              onChange={(e) => updateSelectedNodeConfig('applyBrandKit', e.target.checked)}
                              className="accent-sky-400"
                            />
                            <span>Inject Brand Kit ({bible.brandKit.brandName})</span>
                          </label>
                        </>
                      )}

                      {(selectedNode.kind === 'generate_still' || selectedNode.kind === 'generate_video') && (
                        <>
                          <label className="block space-y-1">
                            <span className="text-xs text-slate-400">Engine Model</span>
                            <select
                              value={String(selectedNode.config.model || '')}
                              onChange={(e) => updateSelectedNodeConfig('model', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                            >
                              {selectedNode.kind === 'generate_still' ? (
                                <>
                                  <option value="free-hydrogen-still">Free Studio Still (Instant Zero-Key)</option>
                                  <option value="gemini-3.1-flash-lite-image">Gemini 3.1 Flash Image (Cloud)</option>
                                </>
                              ) : (
                                <>
                                  <option value="free-hydrogen-motion">Free Studio Motion (Instant FFmpeg)</option>
                                  <option value="gemini-omni-1.2-flash">Gemini Omni 1.2 Flash (Cloud)</option>
                                </>
                              )}
                            </select>
                          </label>
                          {selectedNode.kind === 'generate_video' && (
                            <label className="block space-y-1">
                              <span className="text-xs text-slate-400">Clip Duration (s)</span>
                              <input
                                type="number"
                                min={3}
                                max={12}
                                value={Number(selectedNode.config.durationSeconds || 5)}
                                onChange={(e) =>
                                  updateSelectedNodeConfig('durationSeconds', Number(e.target.value) || 5)
                                }
                                className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs font-mono tabular-nums"
                              />
                            </label>
                          )}
                        </>
                      )}

                      {selectedNode.kind === 'generate_voiceover' && (
                        <label className="block space-y-1">
                          <span className="text-xs text-slate-400">Narrator Voice</span>
                          <select
                            value={String(selectedNode.config.voiceName || 'Kore')}
                            onChange={(e) => updateSelectedNodeConfig('voiceName', e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                          >
                            {['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}

                      {selectedNode.kind === 'generate_music' && (
                        <label className="block space-y-1">
                          <span className="text-xs text-slate-400">Score Mood &amp; Instrumentation</span>
                          <textarea
                            rows={3}
                            value={String(selectedNode.config.mood || '')}
                            onChange={(e) => updateSelectedNodeConfig('mood', e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                          />
                        </label>
                      )}

                      {selectedNode.kind === 'assemble_timeline' && (
                        <>
                          <label className="block space-y-1">
                            <span className="text-xs text-slate-400">Shot Transition Preset</span>
                            <select
                              value={String(selectedNode.config.transitionType || rules.defaultTransitionType)}
                              onChange={(e) => updateSelectedNodeConfig('transitionType', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                            >
                              <option value="cut">Hard Cut</option>
                              <option value="crossfade">Crossfade</option>
                              <option value="dissolve">Cinema Dissolve</option>
                              <option value="wipeleft">Wipe Left</option>
                              <option value="wiperight">Wipe Right</option>
                              <option value="slideup">Slide Up</option>
                              <option value="zoomin">Zoom Reveal</option>
                            </select>
                          </label>
                          <label className="flex items-center gap-2 text-xs text-slate-300">
                            <input
                              type="checkbox"
                              checked={selectedNode.config.duckMusicUnderVoice !== false}
                              onChange={(e) =>
                                updateSelectedNodeConfig('duckMusicUnderVoice', e.target.checked)
                              }
                              className="accent-sky-400"
                            />
                            <span>Enable Fairlight VO Auto-Ducking</span>
                          </label>
                        </>
                      )}

                      {selectedNode.kind === 'director_storyboard' && (
                        <p className="text-xs text-slate-400">
                          Uses AI Director structured scene planner to convert brief + continuity constraints into shot prompts, motion presets, and titles.
                        </p>
                      )}
                      {selectedNode.kind === 'ffmpeg_enhance' && (
                        <p className="text-xs text-slate-400">
                          Runs multi-threaded FFmpeg Lanczos 2x upscale + unsharp pass on the generated video clip before timeline assembly.
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-400">Select a pipeline node to edit its configuration.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: CONTINUITY BIBLE & BRAND KIT */}
        {tab === 'bible' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">
                      Cast, Product &amp; Location Continuity Locker
                    </h2>
                    <p className="text-xs text-slate-400">
                      Set any entry as the System Lead Subject to enforce its traits across AI Director, Stills, Motion Video &amp; Pipelines automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingBible}
                    onClick={() => void handleSaveBible()}
                    className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingBible ? 'Saving...' : 'Save Bible'}</span>
                  </button>
                </div>

                {bibleNotice && (
                  <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-3 py-2">
                    {bibleNotice}
                  </p>
                )}

                <div className="space-y-3">
                  {bible.characters.map((ch) => {
                    const isDefaultActive = rules.activeCharacterId === ch.id;
                    return (
                      <div
                        key={ch.id}
                        className={`p-4 rounded-xl bg-[#0A0D14] border space-y-2 transition-colors ${
                          isDefaultActive ? 'border-emerald-400/50' : 'border-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-semibold text-slate-100 truncate">{ch.name}</span>
                            <span className="text-[11px] font-mono text-indigo-300 uppercase">· {ch.role}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateSystemRule('activeCharacterId', isDefaultActive ? null : ch.id)}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                                isDefaultActive
                                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {isDefaultActive ? '✓ System Lead Subject' : 'Set System Active'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setBible((prev) => ({
                                  ...prev,
                                  characters: prev.characters.filter((x) => x.id !== ch.id),
                                }))
                              }
                              className="p-1 text-slate-500 hover:text-rose-300"
                              title="Remove subject"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-slate-300">{ch.appearancePrompt}</p>
                        <p className="text-[11px] text-slate-400">
                          Wardrobe/Finish: {ch.wardrobeOrFinish} · Camera: {ch.cameraGuidance}
                        </p>
                        {assets.filter((a) => a.mimeType.startsWith('image/')).length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[10px] text-slate-500">Reference Stills:</span>
                            {assets
                              .filter((a) => a.mimeType.startsWith('image/'))
                              .slice(0, 4)
                              .map((img) => {
                                const linked = ch.referenceAssetIds.includes(img.id);
                                return (
                                  <button
                                    key={img.id}
                                    type="button"
                                    onClick={() =>
                                      setBible((prev) => ({
                                        ...prev,
                                        characters: prev.characters.map((x) =>
                                          x.id === ch.id
                                            ? {
                                                ...x,
                                                referenceAssetIds: linked
                                                  ? x.referenceAssetIds.filter((id) => id !== img.id)
                                                  : [...x.referenceAssetIds, img.id].slice(0, 6),
                                              }
                                            : x,
                                        ),
                                      }))
                                    }
                                    className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                                      linked
                                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {linked ? '✓ ' : '+ '}
                                    {img.originalFilename.slice(0, 18)}
                                  </button>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add New Subject */}
                <div className="p-4 rounded-xl bg-[#0B0F19] border border-white/10 space-y-3">
                  <p className="text-xs font-semibold text-slate-200">Add Character, Product or Location</p>
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={newCharName}
                      onChange={(e) => setNewCharName(e.target.value)}
                      placeholder="Name (e.g. Jordan / Sneaker X)"
                      className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                    <select
                      value={newCharRole}
                      onChange={(e) => setNewCharRole(e.target.value as BibleCharacterProfile['role'])}
                      className="px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="lead">Lead Character</option>
                      <option value="supporting">Supporting</option>
                      <option value="product">Hero Product</option>
                      <option value="location">Location Set</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={newCharAppearance}
                    onChange={(e) => setNewCharAppearance(e.target.value)}
                    placeholder="Fixed physical traits, materials, lighting notes..."
                    className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newCharWardrobe}
                      onChange={(e) => setNewCharWardrobe(e.target.value)}
                      placeholder="Wardrobe / surface finish continuity..."
                      className="flex-1 px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={!newCharName.trim()}
                      onClick={handleAddCharacter}
                      className="px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Subject</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Brand Kit Card */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-amber-300" />
                  <h2 className="text-sm font-semibold text-slate-100">Commercial Brand Kit</h2>
                </div>
                <label className="block space-y-1">
                  <span className="text-xs text-slate-400">Brand / Studio Name</span>
                  <input
                    type="text"
                    value={bible.brandKit.brandName}
                    onChange={(e) =>
                      setBible((prev) => ({
                        ...prev,
                        brandKit: { ...prev.brandKit, brandName: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-slate-400">Default Call-to-Action / Tagline</span>
                  <input
                    type="text"
                    value={bible.brandKit.defaultCta}
                    onChange={(e) =>
                      setBible((prev) => ({
                        ...prev,
                        brandKit: { ...prev.brandKit, defaultCta: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs text-slate-400">Primary Brand Hex</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={bible.brandKit.primaryHex}
                        onChange={(e) =>
                          setBible((prev) => ({
                            ...prev,
                            brandKit: { ...prev.brandKit, primaryHex: e.target.value },
                          }))
                        }
                        className="h-8 w-12 rounded bg-[#0A0D14] border border-white/15"
                      />
                      <span className="text-xs font-mono text-slate-300">{bible.brandKit.primaryHex}</span>
                    </div>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-slate-400">Accent Hex</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={bible.brandKit.accentHex}
                        onChange={(e) =>
                          setBible((prev) => ({
                            ...prev,
                            brandKit: { ...prev.brandKit, accentHex: e.target.value },
                          }))
                        }
                        className="h-8 w-12 rounded bg-[#0A0D14] border border-white/15"
                      />
                      <span className="text-xs font-mono text-slate-300">{bible.brandKit.accentHex}</span>
                    </div>
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-xs text-slate-400">Aesthetic Direction</span>
                  <textarea
                    rows={3}
                    value={bible.brandKit.visualTone}
                    onChange={(e) =>
                      setBible((prev) => ({
                        ...prev,
                        brandKit: { ...prev.brandKit, visualTone: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Link
                    to={`/ai-studio${selectedProjectId ? `?projectId=${encodeURIComponent(selectedProjectId)}` : ''}`}
                    className="py-2.5 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>AI Director</span>
                  </Link>
                  <Link
                    to="/3d-studio"
                    className="py-2.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Box className="w-3.5 h-3.5 text-sky-400" />
                    <span>3D &amp; CGI Stage</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: LIVE SYSTEM-WIDE CONTINUITY RULES & STUDIO DISPATCH */}
        {tab === 'rules' && (
          <div className="space-y-6">
            {/* Live Worker & Engine Status Strip */}
            <div className="grid sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-[#101522] border border-white/10">
                <p className="text-[11px] font-medium text-slate-400">System Subject Lock</p>
                <p className="text-sm font-bold text-slate-100 mt-1 truncate">
                  {activeSubject ? activeSubject.name : 'Prompt Only'}
                </p>
                <p className="text-[11px] text-emerald-400 mt-0.5">
                  {rules.autoApplyToAi ? 'Auto-enforced on AI routes' : 'Manual opt-in only'}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#101522] border border-white/10">
                <p className="text-[11px] font-medium text-slate-400">Active Brand Look (LUT)</p>
                <p className="text-sm font-bold text-amber-300 mt-1 truncate">
                  {COLOR_LUT_PRESETS.find((l) => l.id === rules.preferredLutId)?.name || 'Auto Cinema Balance'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">Synced with Color Suite &amp; NLE</p>
              </div>
              <div className="p-4 rounded-xl bg-[#101522] border border-white/10">
                <p className="text-[11px] font-medium text-slate-400">FFmpeg Cloud Worker</p>
                <p className="text-sm font-bold text-sky-300 mt-1 tabular-nums">
                  {capabilities?.ffmpegAvailable ? `${capabilities.ffmpegFilters.length} Filters Online` : 'Standby'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">Free unlimited rendering</p>
              </div>
              <div className="p-4 rounded-xl bg-[#101522] border border-white/10">
                <p className="text-[11px] font-medium text-slate-400">Executed AI Calls</p>
                <p className="text-sm font-bold text-slate-100 mt-1 font-mono tabular-nums">{usageCount}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Zero manual keys required</p>
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-6">
              {/* System-Wide Enforcement Rules */}
              <div className="lg:col-span-7 rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-emerald-400" />
                      <span>Global System Enforcement Rules</span>
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Control how your Continuity Bible, Brand Kit, LUT, and transitions impact every module across the platform.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingBible}
                    onClick={() => void handleSaveBible()}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingBible ? 'Saving...' : 'Save Global Rules'}</span>
                  </button>
                </div>

                {bibleNotice && (
                  <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-3 py-2">
                    {bibleNotice}
                  </p>
                )}

                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs text-slate-300 font-medium">Default Continuity Subject</span>
                    <select
                      value={rules.activeCharacterId ?? ''}
                      onChange={(e) => updateSystemRule('activeCharacterId', e.target.value || null)}
                      className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="">None (Brand Kit Only)</option>
                      {bible.characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.role})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-slate-300 font-medium">Default Pipeline Transition</span>
                    <select
                      value={rules.defaultTransitionType}
                      onChange={(e) =>
                        updateSystemRule('defaultTransitionType', e.target.value as SystemTransitionType)
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="crossfade">Crossfade</option>
                      <option value="dissolve">Cinema Dissolve</option>
                      <option value="cut">Hard Cut</option>
                      <option value="wipeleft">Wipe Left</option>
                      <option value="wiperight">Wipe Right</option>
                      <option value="slideup">Slide Up</option>
                      <option value="zoomin">Zoom Reveal</option>
                    </select>
                  </label>

                  <label className="sm:col-span-2 block space-y-1">
                    <span className="text-xs text-slate-300 font-medium">Global Preferred Cinema LUT (Editor &amp; Color Suite)</span>
                    <select
                      value={rules.preferredLutId ?? ''}
                      onChange={(e) => updateSystemRule('preferredLutId', e.target.value || null)}
                      className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/15 text-xs text-slate-100"
                    >
                      <option value="">Auto-Balance Contrast &amp; Warmth (Dynamic)</option>
                      {COLOR_LUT_PRESETS.map((lut) => (
                        <option key={lut.id} value={lut.id}>
                          {lut.name} — {lut.description}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="space-y-2.5 pt-2">
                  {[
                    {
                      key: 'autoApplyToAi' as const,
                      label: 'Enforce Continuity Subject & Brand Kit on all AI Endpoints',
                      desc: 'Injects active subject traits and brand aesthetic server-side into AI Director, Stills, Motion Video, and Storyboard.',
                    },
                    {
                      key: 'autoApplyBrandToTitles' as const,
                      label: 'Style NLE Titles & Lower-Thirds with Brand Kit Hexes',
                      desc: 'Applies Brand Primary & Accent colors automatically when inserting titles or running pipeline assemblies.',
                    },
                    {
                      key: 'autoApplyBrandTo3D' as const,
                      label: 'Sync Brand Name & Accent Color to 3D & CGI Workbench',
                      desc: 'Initializes 3D Title Plate, Accent Glow, and Rim Light from your Brand Kit when launching the 3D Stage.',
                    },
                    {
                      key: 'autoEnableVoDucking' as const,
                      label: 'Enable Fairlight VO Auto-Ducking on New Projects & Pipelines',
                      desc: 'Automatically attenuates background music when voiceover or dialogue clips are active.',
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-start gap-3 p-3 rounded-lg bg-[#0A0D14] border border-white/10 cursor-pointer hover:border-white/20"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(rules[item.key])}
                        onChange={(e) => updateSystemRule(item.key, e.target.checked)}
                        className="mt-0.5 accent-emerald-400"
                      />
                      <div>
                        <p className="text-xs font-medium text-slate-100">{item.label}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">{item.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Cross-Studio Direct Dispatch Actions */}
              <div className="lg:col-span-5 rounded-xl bg-[#101522] border border-white/10 p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Cross-Studio Direct Launchers</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Execute your active Workflow &amp; Continuity Bible directly inside any studio module.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={runningPipeline}
                    onClick={() => void handleRunPipeline(true)}
                    className="w-full p-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-left flex items-center justify-between gap-3 transition-colors"
                  >
                    <div>
                      <p className="text-xs font-semibold text-emerald-200">
                        {runningPipeline ? 'Executing Pipeline...' : `Execute "${activePipeline?.name}" → Editor`}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Generates scenes, keyframes, score, and opens NLE timeline with Brand Kit applied
                      </p>
                    </div>
                    <Play className="w-4 h-4 text-emerald-300 shrink-0" />
                  </button>

                  <Link
                    to={`/ai-studio${selectedProjectId ? `?projectId=${encodeURIComponent(selectedProjectId)}` : ''}`}
                    className="w-full p-3.5 rounded-xl bg-[#0A0D14] hover:bg-white/5 border border-white/10 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-100">Launch AI Director &amp; Media Lab</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Pre-locked to {activeSubject?.name || bible.brandKit.brandName}
                      </p>
                    </div>
                    <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                  </Link>

                  <Link
                    to="/3d-studio"
                    className="w-full p-3.5 rounded-xl bg-[#0A0D14] hover:bg-white/5 border border-white/10 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-100">Launch 3D &amp; CGI Workbench</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Syncs 3D title "{bible.brandKit.brandName}" &amp; {bible.brandKit.primaryHex} PBR rim
                      </p>
                    </div>
                    <Box className="w-4 h-4 text-indigo-400 shrink-0" />
                  </Link>

                  <Link
                    to={`/color-studio${selectedProjectId ? `?projectId=${encodeURIComponent(selectedProjectId)}` : ''}`}
                    className="w-full p-3.5 rounded-xl bg-[#0A0D14] hover:bg-white/5 border border-white/10 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-100">Launch Color Grading Suite</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Edit or update global preferred LUT across project timelines
                      </p>
                    </div>
                    <Palette className="w-4 h-4 text-amber-300 shrink-0" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </StudioShell>
  );
}

import type {
  ClipColorGrade,
  ProjectRecord,
  TimelineClip,
  TimelineDocument,
} from '../types/studio.ts';

export type StudioInspectorTab = 'properties' | 'color' | 'ai' | 'versions' | 'cgi';
export type StudioLeftTab = 'media' | 'titles' | 'vfx';

export interface StudioRouteOptions {
  projectId?: string | null;
  clipId?: string | null;
  tab?: string | null;
  inspectorTab?: StudioInspectorTab | null;
  leftTab?: StudioLeftTab | null;
}

export interface EditableClipSummary {
  id: string;
  name: string;
  trackName: string;
  displayLabel: string;
  kind: TimelineClip['kind'];
  assetId: string | null;
  colorGrade: ClipColorGrade;
  blurAmount: number;
}

const PROJECT_SCOPED_PATHS = new Set([
  '/ai-studio',
  '/workflows',
  '/assets',
  '/renders',
  '/3d-studio',
  '/color-studio',
]);

export function isProjectScopedRoute(pathname: string): boolean {
  return PROJECT_SCOPED_PATHS.has(pathname);
}

export function buildStudioRouteUrl(route: string, opts: StudioRouteOptions = {}): string {
  const params = new URLSearchParams();
  if (opts.projectId && opts.projectId.trim()) {
    params.set('projectId', opts.projectId.trim());
  }
  if (opts.clipId && opts.clipId.trim()) {
    params.set('clipId', opts.clipId.trim());
  }
  if (opts.tab && opts.tab.trim()) {
    params.set('tab', opts.tab.trim());
  }
  if (opts.inspectorTab) {
    params.set('inspectorTab', opts.inspectorTab);
  }
  if (opts.leftTab) {
    params.set('leftTab', opts.leftTab);
  }
  const qs = params.toString();
  return qs ? `${route}?${qs}` : route;
}

export function buildEditorUrl(
  projectId: string,
  opts: Pick<StudioRouteOptions, 'clipId' | 'inspectorTab' | 'leftTab'> = {},
): string {
  const base = `/editor/${encodeURIComponent(projectId)}`;
  return buildStudioRouteUrl(base, {
    clipId: opts.clipId,
    inspectorTab: opts.inspectorTab,
    leftTab: opts.leftTab,
  });
}

export function resolveActiveProjectId(
  requestedProjectId: string | null | undefined,
  storedProjectId: string | null | undefined,
  projects: Array<Pick<ProjectRecord, 'id'>>,
): string {
  if (projects.length === 0) return '';
  const validIds = new Set(projects.map((p) => p.id));
  if (requestedProjectId && validIds.has(requestedProjectId)) {
    return requestedProjectId;
  }
  if (storedProjectId && validIds.has(storedProjectId)) {
    return storedProjectId;
  }
  return projects[0].id;
}

export function extractEditableClipsFromTimeline(
  timeline: TimelineDocument | null | undefined,
  includeTitles = false,
): EditableClipSummary[] {
  if (!timeline) return [];
  const items: EditableClipSummary[] = [];
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (!includeTitles && clip.kind !== 'media') continue;
      items.push({
        id: clip.id,
        name: clip.name,
        trackName: track.name,
        displayLabel: `${track.name}: ${clip.name}`,
        kind: clip.kind,
        assetId: clip.assetId,
        colorGrade: clip.colorGrade,
        blurAmount: clip.blurAmount,
      });
    }
  }
  return items;
}

export function findPreferredClip(
  timeline: TimelineDocument | null | undefined,
  preferredClipId: string | null | undefined,
): EditableClipSummary | null {
  const allMedia = extractEditableClipsFromTimeline(timeline, false);
  const allClips = allMedia.length > 0 ? allMedia : extractEditableClipsFromTimeline(timeline, true);
  if (allClips.length === 0) return null;
  if (preferredClipId) {
    const exact =
      allMedia.find((c) => c.id === preferredClipId) ||
      extractEditableClipsFromTimeline(timeline, true).find((c) => c.id === preferredClipId);
    if (exact) return exact;
  }
  return allClips[0];
}

export function parseInspectorTabParam(value: string | null | undefined): StudioInspectorTab | null {
  if (
    value === 'properties' ||
    value === 'color' ||
    value === 'ai' ||
    value === 'versions' ||
    value === 'cgi'
  ) {
    return value;
  }
  return null;
}

export function parseLeftTabParam(value: string | null | undefined): StudioLeftTab | null {
  if (value === 'media' || value === 'titles' || value === 'vfx') {
    return value;
  }
  return null;
}

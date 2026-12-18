import { create } from 'zustand';
import { api } from '../lib/api';
import { resolveActiveProjectId } from '../lib/studioNavigation';
import type { ProjectRecord } from '../types/studio';

const STORAGE_KEY_PROJECT = 'ai_studio_active_project_v1';
const STORAGE_KEY_CLIP = 'ai_studio_active_clip_v1';

function readStoredString(key: string): string {
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeStoredString(key: string, value: string): void {
  try {
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage restrictions
  }
}

interface StudioContextState {
  projects: ProjectRecord[];
  activeProjectId: string;
  activeClipId: string;
  loadingProjects: boolean;
  loadedForUserId: string | null;
  setActiveProjectId: (projectId: string) => void;
  setActiveClipId: (clipId: string) => void;
  syncProjects: (projects: ProjectRecord[], preferredProjectId?: string | null) => string;
  upsertProject: (project: ProjectRecord) => void;
  refreshProjects: (userId?: string | null, preferredProjectId?: string | null) => Promise<ProjectRecord[]>;
  clearContext: () => void;
}

export const useStudioContextStore = create<StudioContextState>((set, get) => ({
  projects: [],
  activeProjectId: readStoredString(STORAGE_KEY_PROJECT),
  activeClipId: readStoredString(STORAGE_KEY_CLIP),
  loadingProjects: false,
  loadedForUserId: null,

  setActiveProjectId: (projectId) => {
    const prev = get().activeProjectId;
    writeStoredString(STORAGE_KEY_PROJECT, projectId);
    if (prev !== projectId) {
      writeStoredString(STORAGE_KEY_CLIP, '');
      set({ activeProjectId: projectId, activeClipId: '' });
    } else {
      set({ activeProjectId: projectId });
    }
  },

  setActiveClipId: (clipId) => {
    writeStoredString(STORAGE_KEY_CLIP, clipId);
    set({ activeClipId: clipId });
  },

  syncProjects: (projects, preferredProjectId) => {
    const resolved = resolveActiveProjectId(
      preferredProjectId,
      get().activeProjectId || readStoredString(STORAGE_KEY_PROJECT),
      projects,
    );
    const prevId = get().activeProjectId;
    writeStoredString(STORAGE_KEY_PROJECT, resolved);
    if (prevId && resolved && prevId !== resolved) {
      writeStoredString(STORAGE_KEY_CLIP, '');
      set({ projects, activeProjectId: resolved, activeClipId: '' });
    } else {
      set({ projects, activeProjectId: resolved });
    }
    return resolved;
  },

  upsertProject: (project) => {
    set((state) => {
      const exists = state.projects.some((p) => p.id === project.id);
      const projects = exists
        ? state.projects.map((p) => (p.id === project.id ? project : p))
        : [project, ...state.projects];
      writeStoredString(STORAGE_KEY_PROJECT, project.id);
      return { projects, activeProjectId: project.id };
    });
  },

  refreshProjects: async (userId, preferredProjectId) => {
    const { loadingProjects } = get();
    if (loadingProjects) return get().projects;
    set({ loadingProjects: true });
    try {
      const res = await api.listProjects('active');
      get().syncProjects(res.projects, preferredProjectId);
      if (userId) {
        set({ loadedForUserId: userId });
      }
      return res.projects;
    } catch {
      return get().projects;
    } finally {
      set({ loadingProjects: false });
    }
  },

  clearContext: () => {
    writeStoredString(STORAGE_KEY_PROJECT, '');
    writeStoredString(STORAGE_KEY_CLIP, '');
    set({ projects: [], activeProjectId: '', activeClipId: '', loadedForUserId: null });
  },
}));

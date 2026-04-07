import {
  createStore,
  get,
  set,
  del,
  keys,
} from "idb-keyval";
import { clearAppStateForLocalStorage } from "@excalidraw/excalidraw/appState";
import { getNonDeletedElements } from "@excalidraw/element";
import { randomId } from "@excalidraw/common";

import { STORAGE_KEYS } from "../app_constants";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SceneId = string;

export interface SceneMeta {
  id: SceneId;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface SceneData {
  elements: ExcalidrawElement[];
  appState: Partial<AppState> | null;
  fileIds: string[];
}

// ---------------------------------------------------------------------------
// IDB stores
// ---------------------------------------------------------------------------

const scenesMetaStore = createStore("scenes-meta-db", "scenes-meta-store");
const scenesDataStore = createStore("scenes-data-db", "scenes-data-store");

// ---------------------------------------------------------------------------
// Key helpers
// ---------------------------------------------------------------------------

const elementsKey = (id: SceneId) => `scene:${id}:elements`;
const appStateKey = (id: SceneId) => `scene:${id}:appState`;
const fileIdsKey = (id: SceneId) => `scene:${id}:fileIds`;

// ---------------------------------------------------------------------------
// Meta operations
// ---------------------------------------------------------------------------

export const getScenesMeta = (): Promise<SceneMeta[]> =>
  get<SceneMeta[]>("scenes-meta", scenesMetaStore).then((v) => v ?? []);

export const setScenesMeta = (meta: SceneMeta[]): Promise<void> =>
  set("scenes-meta", meta, scenesMetaStore);

export const getActiveSceneId = (): Promise<SceneId | null> =>
  get<SceneId>("active-scene-id", scenesMetaStore).then((v) => v ?? null);

export const setActiveSceneId = (id: SceneId): Promise<void> =>
  set("active-scene-id", id, scenesMetaStore);

// ---------------------------------------------------------------------------
// Data operations
// ---------------------------------------------------------------------------

export const saveSceneData = async (
  id: SceneId,
  data: {
    elements: readonly ExcalidrawElement[];
    appState: AppState | Partial<AppState>;
    fileIds?: string[];
  },
): Promise<void> => {
  const cleanedAppState = clearAppStateForLocalStorage(
    data.appState as Partial<AppState>,
  );

  await Promise.all([
    set(elementsKey(id), getNonDeletedElements(data.elements), scenesDataStore),
    set(appStateKey(id), cleanedAppState, scenesDataStore),
    data.fileIds
      ? set(fileIdsKey(id), data.fileIds, scenesDataStore)
      : Promise.resolve(),
  ]);

  // Update updatedAt in meta
  const meta = await getScenesMeta();
  const idx = meta.findIndex((s) => s.id === id);
  if (idx >= 0) {
    meta[idx] = { ...meta[idx], updatedAt: Date.now() };
    await setScenesMeta(meta);
  }
};

export const loadSceneData = async (
  id: SceneId,
): Promise<SceneData | null> => {
  const [elements, appState, fileIds] = await Promise.all([
    get<ExcalidrawElement[]>(elementsKey(id), scenesDataStore),
    get<Partial<AppState>>(appStateKey(id), scenesDataStore),
    get<string[]>(fileIdsKey(id), scenesDataStore),
  ]);

  if (!elements && !appState) {
    return null;
  }

  return {
    elements: elements ?? [],
    appState: appState ?? null,
    fileIds: fileIds ?? [],
  };
};

export const deleteSceneData = async (id: SceneId): Promise<void> => {
  await Promise.all([
    del(elementsKey(id), scenesDataStore),
    del(appStateKey(id), scenesDataStore),
    del(fileIdsKey(id), scenesDataStore),
  ]);
};

// ---------------------------------------------------------------------------
// File reference counting
// ---------------------------------------------------------------------------

export const getAllReferencedFileIds = async (): Promise<Set<string>> => {
  const allKeys = await keys(scenesDataStore);
  const fileIdKeys = (allKeys as string[]).filter((k) =>
    k.endsWith(":fileIds"),
  );

  const allFileIds = new Set<string>();

  for (const key of fileIdKeys) {
    const ids = await get<string[]>(key, scenesDataStore);
    if (ids) {
      for (const id of ids) {
        allFileIds.add(id);
      }
    }
  }

  return allFileIds;
};

// ---------------------------------------------------------------------------
// Migration from localStorage
// ---------------------------------------------------------------------------

const migrateFromLocalStorage = async (): Promise<{
  meta: SceneMeta[];
  activeId: SceneId;
}> => {
  const id = randomId();
  const now = Date.now();

  let elements: ExcalidrawElement[] = [];
  let appState: Partial<AppState> | null = null;

  try {
    const savedElements = localStorage.getItem(
      STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS,
    );
    if (savedElements) {
      elements = JSON.parse(savedElements);
    }
  } catch (e) {
    console.error("Failed to migrate elements from localStorage", e);
  }

  try {
    const savedState = localStorage.getItem(
      STORAGE_KEYS.LOCAL_STORAGE_APP_STATE,
    );
    if (savedState) {
      appState = JSON.parse(savedState);
    }
  } catch (e) {
    console.error("Failed to migrate appState from localStorage", e);
  }

  const meta: SceneMeta = {
    id,
    name: "Scene 1",
    createdAt: now,
    updatedAt: now,
  };

  // Save to IDB
  await setScenesMeta([meta]);
  await setActiveSceneId(id);

  if (elements.length > 0 || appState) {
    await Promise.all([
      set(elementsKey(id), elements, scenesDataStore),
      appState
        ? set(appStateKey(id), appState, scenesDataStore)
        : Promise.resolve(),
    ]);
  }

  // Mark migration complete
  try {
    localStorage.setItem(STORAGE_KEYS.MULTI_SCENE_MIGRATED, "true");
  } catch (e) {
    console.error("Failed to set migration flag", e);
  }

  return { meta: [meta], activeId: id };
};

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

export const initializeSceneStore = async (): Promise<{
  meta: SceneMeta[];
  activeId: SceneId;
}> => {
  const existingMeta = await getScenesMeta();

  if (existingMeta.length > 0) {
    const activeId = await getActiveSceneId();
    // Validate activeId is still in the list
    const validActiveId =
      activeId && existingMeta.some((s) => s.id === activeId)
        ? activeId
        : existingMeta[0].id;

    if (validActiveId !== activeId) {
      await setActiveSceneId(validActiveId);
    }

    return { meta: existingMeta, activeId: validActiveId };
  }

  // No scenes in IDB — check if we need to migrate from localStorage
  return migrateFromLocalStorage();
};

// ---------------------------------------------------------------------------
// Create a new scene
// ---------------------------------------------------------------------------

export const createNewScene = async (
  name?: string,
): Promise<{ meta: SceneMeta[]; newScene: SceneMeta }> => {
  const existing = await getScenesMeta();
  const id = randomId();
  const now = Date.now();

  const newScene: SceneMeta = {
    id,
    name: name ?? `Scene ${existing.length + 1}`,
    createdAt: now,
    updatedAt: now,
  };

  const updated = [...existing, newScene];
  await setScenesMeta(updated);
  await setActiveSceneId(id);

  return { meta: updated, newScene };
};

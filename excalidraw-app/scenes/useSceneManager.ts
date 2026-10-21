import { useCallback, useRef } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { clearAppStateForLocalStorage } from "@excalidraw/excalidraw/appState";
import { restoreAppState } from "@excalidraw/excalidraw/data/restore";
import { debounce } from "@excalidraw/common";

import { appJotaiStore, useAtom } from "excalidraw-app/app-jotai";
import { SAVE_TO_LOCAL_STORAGE_TIMEOUT } from "../app_constants";
import { LocalData } from "../data/LocalData";

import {
  saveSceneData,
  loadSceneData,
  deleteSceneData,
  setScenesMeta,
  setActiveSceneId,
  createNewScene,
  getScenesMeta,
} from "./SceneStore";
import { scenesMetaAtom, activeSceneIdAtom } from "./atoms";

import type { SceneId, SceneMeta } from "./SceneStore";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

// ---------------------------------------------------------------------------
// Extract file IDs referenced by elements
// ---------------------------------------------------------------------------

const getFileIdsFromElements = (
  elements: readonly ExcalidrawElement[],
): string[] => {
  const fileIds = new Set<string>();
  for (const el of elements) {
    if ("fileId" in el && el.fileId) {
      fileIds.add(el.fileId as string);
    }
  }
  return [...fileIds];
};

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export const useSceneManager = (
  excalidrawAPI: ExcalidrawImperativeAPI | null,
) => {
  const [scenes, setScenes] = useAtom(scenesMetaAtom);
  const [activeSceneId, setActiveSceneIdState] = useAtom(activeSceneIdAtom);

  const isSwitchingRef = useRef(false);

  // -------------------------------------------------------------------------
  // Debounced save for the active scene (called from onChange)
  // -------------------------------------------------------------------------

  const debouncedSaveRef = useRef(
    debounce(
      async (
        sceneId: SceneId,
        elements: readonly ExcalidrawElement[],
        appState: AppState,
        files: BinaryFiles,
        onFilesSaved: () => void,
      ) => {
        const fileIds = getFileIdsFromElements(elements);
        await saveSceneData(sceneId, { elements, appState, fileIds });
        await LocalData.fileStorage.saveFiles({ elements, files });
        onFilesSaved();
      },
      SAVE_TO_LOCAL_STORAGE_TIMEOUT,
    ),
  );

  const saveCurrentScene = useCallback(
    (
      elements: readonly ExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
      onFilesSaved: () => void,
    ) => {
      const id = appJotaiStore.get(activeSceneIdAtom);
      if (!id || isSwitchingRef.current || LocalData.isSavePaused()) {
        return;
      }
      debouncedSaveRef.current(id, elements, appState, files, onFilesSaved);
    },
    [],
  );

  const flushSave = useCallback(() => {
    debouncedSaveRef.current.flush();
  }, []);

  // -------------------------------------------------------------------------
  // Flush-save the current scene from the imperative API
  // -------------------------------------------------------------------------

  const flushCurrentScene = useCallback(async () => {
    if (!excalidrawAPI) {
      return;
    }
    const id = appJotaiStore.get(activeSceneIdAtom);
    if (!id) {
      return;
    }

    debouncedSaveRef.current.flush();

    const elements = excalidrawAPI.getSceneElements();
    const appState = excalidrawAPI.getAppState();
    const fileIds = getFileIdsFromElements(elements);
    await saveSceneData(id, { elements, appState, fileIds });
  }, [excalidrawAPI]);

  // -------------------------------------------------------------------------
  // Switch scene
  // -------------------------------------------------------------------------

  const switchScene = useCallback(
    async (targetId: SceneId) => {
      if (!excalidrawAPI || targetId === appJotaiStore.get(activeSceneIdAtom)) {
        return;
      }

      isSwitchingRef.current = true;

      try {
        // Save current scene
        await flushCurrentScene();

        // Load target scene
        const data = await loadSceneData(targetId);

        // Update active scene
        setActiveSceneIdState(targetId);
        await setActiveSceneId(targetId);

        // Migrate stored preferences while preserving runtime editor state.
        excalidrawAPI.updateScene({
          elements: data?.elements ?? [],
          ...(data?.appState
            ? {
                appState: {
                  ...excalidrawAPI.getAppState(),
                  ...clearAppStateForLocalStorage(
                    restoreAppState(data.appState, null),
                  ),
                },
              }
            : {}),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        excalidrawAPI.history.clear();

        // Load files for this scene
        if (data?.fileIds && data.fileIds.length > 0) {
          const { loadedFiles } = await LocalData.fileStorage.getFiles(
            data.fileIds as FileId[],
          );
          if (loadedFiles.length > 0) {
            excalidrawAPI.addFiles(loadedFiles);
          }
        }
      } finally {
        isSwitchingRef.current = false;
      }
    },
    [excalidrawAPI, flushCurrentScene, setActiveSceneIdState],
  );

  // -------------------------------------------------------------------------
  // Create new scene
  // -------------------------------------------------------------------------

  const createScene = useCallback(async () => {
    if (!excalidrawAPI) {
      return;
    }

    // Save current scene first
    await flushCurrentScene();

    const { meta, newScene } = await createNewScene();

    setScenes(meta);
    setActiveSceneIdState(newScene.id);

    // Clear editor for new scene
    excalidrawAPI.resetScene();
    excalidrawAPI.history.clear();
  }, [excalidrawAPI, flushCurrentScene, setScenes, setActiveSceneIdState]);

  // -------------------------------------------------------------------------
  // Rename scene
  // -------------------------------------------------------------------------

  const renameScene = useCallback(
    async (id: SceneId, name: string) => {
      const currentMeta = appJotaiStore.get(scenesMetaAtom);
      const updated = currentMeta.map((s) =>
        s.id === id ? { ...s, name, updatedAt: Date.now() } : s,
      );
      setScenes(updated);
      await setScenesMeta(updated);
    },
    [setScenes],
  );

  // -------------------------------------------------------------------------
  // Delete scene
  // -------------------------------------------------------------------------

  const deleteScene = useCallback(
    async (id: SceneId) => {
      const currentMeta = appJotaiStore.get(scenesMetaAtom);
      if (currentMeta.length <= 1) {
        return; // Can't delete last scene
      }

      if (!window.confirm("Delete this scene? This cannot be undone.")) {
        return;
      }

      const idx = currentMeta.findIndex((s) => s.id === id);
      const updated = currentMeta.filter((s) => s.id !== id);

      setScenes(updated);
      await setScenesMeta(updated);
      await deleteSceneData(id);

      // If we deleted the active scene, switch to an adjacent one
      const currentActiveId = appJotaiStore.get(activeSceneIdAtom);
      if (currentActiveId === id) {
        const nextIdx = Math.min(idx, updated.length - 1);
        await switchScene(updated[nextIdx].id);
      }
    },
    [setScenes, switchScene],
  );

  return {
    scenes,
    activeSceneId,
    createScene,
    switchScene,
    renameScene,
    deleteScene,
    saveCurrentScene,
    flushSave,
    flushCurrentScene,
    setScenes,
    setActiveSceneIdState,
    isSwitchingRef,
  };
};

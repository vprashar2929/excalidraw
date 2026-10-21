import { clear, createStore, set } from "idb-keyval";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import {
  fireEvent,
  render,
  unmountComponent,
  waitFor,
} from "@excalidraw/excalidraw/tests/test-utils";

import ExcalidrawApp from "../App";
import { appJotaiStore } from "../app-jotai";
import { activeSceneIdAtom, scenesMetaAtom } from "../scenes/atoms";
import {
  createNewScene,
  loadSceneData,
  saveSceneData,
  setActiveSceneId,
} from "../scenes/SceneStore";

const scenesMetaStore = createStore("scenes-meta-db", "scenes-meta-store");
const scenesDataStore = createStore("scenes-data-db", "scenes-data-store");

describe("scene switching", () => {
  afterEach(async () => {
    unmountComponent();
    appJotaiStore.set(activeSceneIdAtom, null);
    appJotaiStore.set(scenesMetaAtom, []);
    await Promise.all([clear(scenesMetaStore), clear(scenesDataStore)]);
  });

  it("migrates an inactive scene saved before the stroke width schema change", async () => {
    const { newScene: current } = await createNewScene("Current scene");
    await saveSceneData(current.id, {
      elements: [],
      appState: { currentItemStrokeWidthKey: "thin" },
    });

    const { newScene: legacy } = await createNewScene("Legacy scene");
    // Seed the previous on-disk format directly: saveSceneData uses the new schema.
    await set(
      `scene:${legacy.id}:appState`,
      { currentItemStrokeWidth: 4, scrollX: 100, scrollY: 50 },
      scenesDataStore,
    );
    await setActiveSceneId(current.id);

    const { getByTitle } = await render(<ExcalidrawApp />);
    expect(window.h.state.currentItemStrokeWidthKey).toBe("thin");
    API.setAppState({ viewModeEnabled: true });

    fireEvent.click(getByTitle("Legacy scene"));
    await waitFor(() => {
      expect(window.h.state.currentItemStrokeWidthKey).toBe("bold");
      expect(window.h.state.scrollX).toBe(100);
      expect(window.h.state.scrollY).toBe(50);
    });
    expect(window.h.state.viewModeEnabled).toBe(true);

    fireEvent.click(getByTitle("Current scene"));
    await waitFor(() => {
      expect(window.h.state.currentItemStrokeWidthKey).toBe("thin");
    });
    const savedLegacy = await loadSceneData(legacy.id);
    expect(savedLegacy?.appState?.currentItemStrokeWidthKey).toBe("bold");
    expect(savedLegacy?.appState).not.toHaveProperty("currentItemStrokeWidth");
  });
});

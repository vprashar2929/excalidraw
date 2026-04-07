import { atom } from "excalidraw-app/app-jotai";

import type { SceneId, SceneMeta } from "./SceneStore";

export const scenesMetaAtom = atom<SceneMeta[]>([]);
export const activeSceneIdAtom = atom<SceneId | null>(null);

import { useCallback, useRef, useState } from "react";

import type { SceneId, SceneMeta } from "./SceneStore";

import "./SceneTabBar.scss";

interface SceneTabBarProps {
  scenes: SceneMeta[];
  activeSceneId: SceneId | null;
  theme: string;
  onSwitch: (id: SceneId) => void;
  onCreate: () => void;
  onRename: (id: SceneId, name: string) => void;
  onDelete: (id: SceneId) => void;
}

const SceneTab = ({
  scene,
  isActive,
  canDelete,
  onSwitch,
  onRename,
  onDelete,
}: {
  scene: SceneMeta;
  isActive: boolean;
  canDelete: boolean;
  onSwitch: (id: SceneId) => void;
  onRename: (id: SceneId, name: string) => void;
  onDelete: (id: SceneId) => void;
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(scene.name);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDoubleClick = useCallback(() => {
    setEditName(scene.name);
    setIsEditing(true);
    // Focus after render
    requestAnimationFrame(() => inputRef.current?.select());
  }, [scene.name]);

  const commitRename = useCallback(() => {
    const trimmed = editName.trim();
    if (trimmed && trimmed !== scene.name) {
      onRename(scene.id, trimmed);
    }
    setIsEditing(false);
  }, [editName, scene.id, scene.name, onRename]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        commitRename();
      } else if (e.key === "Escape") {
        setIsEditing(false);
      }
    },
    [commitRename],
  );

  return (
    <button
      className={`scene-tab ${isActive ? "scene-tab--active" : ""}`}
      onClick={() => onSwitch(scene.id)}
      onDoubleClick={handleDoubleClick}
      title={scene.name}
    >
      {isEditing ? (
        <input
          ref={inputRef}
          className="scene-tab__name-input"
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onBlur={commitRename}
          onKeyDown={handleKeyDown}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <span>{scene.name}</span>
      )}
      {canDelete && (
        <span
          className="scene-tab__close"
          role="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(scene.id);
          }}
        >
          &times;
        </span>
      )}
    </button>
  );
};

export const SceneTabBar = ({
  scenes,
  activeSceneId,
  theme,
  onSwitch,
  onCreate,
  onRename,
  onDelete,
}: SceneTabBarProps) => {
  return (
    <div className={`scene-tab-bar ${theme === "dark" ? "scene-tab-bar--dark" : ""}`}>
      {scenes.map((scene) => (
        <SceneTab
          key={scene.id}
          scene={scene}
          isActive={scene.id === activeSceneId}
          canDelete={scenes.length > 1}
          onSwitch={onSwitch}
          onRename={onRename}
          onDelete={onDelete}
        />
      ))}
      <button
        className="scene-tab-bar__add"
        onClick={onCreate}
        title="New scene"
      >
        +
      </button>
    </div>
  );
};

import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X } from "lucide-react";

const controls = [
  ["Minimize", Minus, 17, () => getCurrentWindow().minimize()],
  ["Maximize", Square, 13, () => getCurrentWindow().toggleMaximize()],
  ["Close", X, 18, () => getCurrentWindow().close()],
] as const;
/** The window has no Windows title bar. The header is dragged instead. */
export default function WindowButtons() {
  if (!isTauri()) return null;
  return (
    <div className="window-buttons">
      {controls.map(([name, Icon, size, act]) => (
        <button
          key={name}
          aria-label={name + " window"}
          title={name}
          onClick={() => void act()}
        >
          <Icon size={size} />
        </button>
      ))}
    </div>
  );
}

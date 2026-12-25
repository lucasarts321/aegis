import { useState } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { useLibrary } from "./reference";
import { pcProblem } from "./pc-setup";

/** Shown only while Aegis gets a new PC ready or needs the Dota folder. */
export default function DotaFolder() {
  const { setup, chooseDota } = useLibrary();
  const [folder, type] = useState("");
  const [error, report] = useState("");
  if (setup?.working && setup.total > 0 && setup.done < setup.total)
    return (
      <div className="home-alert" data-tone="good" role="status">
        <LoaderCircle size={22} aria-hidden="true" />
        <div>
          <strong>Copying pictures from your Dota folder</strong>
          <p>
            {setup.done} of {setup.total}. This happens once, and again after
            Dota updates.
          </p>
        </div>
      </div>
    );
  const problem = pcProblem(setup);
  if (!problem) return null;
  const go = (path?: string) => {
    report("");
    chooseDota(path).catch((e) => report(String(e)));
  };
  return (
    <div className="home-alert" role="status">
      <CircleAlert size={22} aria-hidden="true" />
      <div>
        <strong>{problem[0]}</strong>
        <p>{error || problem[1]}</p>
        {!setup?.dota && (
          <form
            className="dota-folder"
            onSubmit={(e) => {
              e.preventDefault();
              go(folder);
            }}
          >
            <input
              aria-label="Dota 2 folder"
              placeholder={"D:\\SteamLibrary"}
              value={folder}
              onChange={(e) => type(e.target.value)}
            />
            <button className="act main" disabled={!folder.trim()}>
              Use this folder
            </button>
          </form>
        )}
      </div>
      {setup?.dota && (
        <button className="act main" onClick={() => go()}>
          Try again
        </button>
      )}
    </div>
  );
}

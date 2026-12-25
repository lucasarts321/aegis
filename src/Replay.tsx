import SearchFrames from "./SearchFrames";
import { useEffect, useRef, useState } from "react";
import {
  BookmarkPlus,
  Download,
  Film,
  FolderOpen,
  Gem,
  Play,
  Store,
  Trophy,
  X,
} from "lucide-react";
import "./replay.css";

const tags = { Shop: Store, Souvenir: Gem, Scoreboard: Trophy };
type Tag = keyof typeof tags;
type Marker = { id: string; seconds: number; tag: Tag; note: string };

function clock(seconds: number) {
  const time = Math.floor(seconds);
  return [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60]
    .slice(time < 3600 ? 1 : 0)
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}

function restore(key: string) {
  try {
    const rows: Marker[] = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (
      !Array.isArray(rows) ||
      !rows.every(
        (m) =>
          m &&
          typeof m.id === "string" &&
          Number.isFinite(m.seconds) &&
          m.seconds >= 0 &&
          Object.hasOwn(tags, m.tag) &&
          typeof m.note === "string",
      )
    )
      throw Error();
    return { rows, error: "" };
  } catch {
    return {
      rows: [] as Marker[],
      error:
        "Saved timestamps could not be read. Export new notes before closing.",
    };
  }
}

export default function Replay() {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState("");
  function open(video?: File) {
    if (!video) return;
    if (
      !/\.(mp4|m4v|mov|webm)$/i.test(video.name) &&
      !video.type.startsWith("video/")
    ) {
      setMessage("Choose a video recording. Dota .dem files cannot play here.");
      return;
    }
    setMessage("");
    setFile(video);
  }
  const fingerprint =
    file && JSON.stringify([file.name, file.size, file.lastModified]);
  return (
    <div className="replay">
      <div className="rp-head">
        <h2>Recording review</h2>
        <input
          hidden
          type="file"
          ref={picker}
          accept="video/*,.mp4,.mov,.webm,.m4v"
          onChange={(e) => {
            open(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {file && (
          <button onClick={() => picker.current?.click()}>
            <FolderOpen />
            Change recording
          </button>
        )}
      </div>
      {message && <p role="alert">{message}</p>}
      {file && fingerprint ? (
        <Studio
          file={file}
          key={fingerprint}
          storageKey={"aegis.replay.1." + fingerprint}
        />
      ) : (
        <div
          className="rp-empty"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            open(e.dataTransfer.files[0]);
          }}
        >
          <Film size={40} strokeWidth={1.35} />
          <h3>Review a run</h3>
          <p>
            Drop a recording here to mark purchases, souvenir picks and final
            scores. Your video stays on this device.
          </p>
          <button
            className="rp-primary"
            onClick={() => picker.current?.click()}
          >
            <FolderOpen />
            Choose recording
          </button>
          <small>MP4 (H.264) recommended</small>
        </div>
      )}
    </div>
  );
}

function Studio({ file, storageKey }: { file: File; storageKey: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [initial] = useState(() => restore(storageKey));
  const [rows, setRows] = useState(initial.rows);
  const [error, setError] = useState(initial.error);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tag, setTag] = useState<Tag>("Shop");
  const [note, setNote] = useState("");
  const [removed, setRemoved] = useState<Marker>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const el = video.current!;
    el.src = url;
    return () => {
      el.pause();
      el.removeAttribute("src");
      el.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);
  function save(items: Marker[]) {
    const next = [...items].sort((a, b) => a.seconds - b.seconds);
    setRows(next);
    if (initial.error) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setError("");
    } catch {
      setError("Storage unavailable. Export your notes before closing.");
    }
  }
  function mark() {
    const el = video.current;
    if (!ready || !el) return;
    el.pause();
    save([
      ...rows,
      {
        id: crypto.randomUUID(),
        seconds: el.currentTime,
        tag,
        note: note.trim(),
      },
    ]);
    setNote("");
  }
  function download() {
    const data = {
      version: 1,
      recording: file.name,
      bytes: file.size,
      lastModified: file.lastModified,
      markers: rows,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name + ".markers.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return (
    <div className="rp-studio">
      <div className="rp-main">
        <video
          ref={video}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={() => {
            setReady(true);
            setFailed(false);
          }}
          onError={() => {
            setFailed(true);
            setReady(false);
          }}
        />
        {failed && (
          <p role="alert">
            This video could not play. Try an H.264 MP4 recording.
          </p>
        )}
        <p className="rp-file" title={file.name}>
          {file.name}
        </p>
        <div className="rp-tags" role="group" aria-label="Decision type">
          {(Object.keys(tags) as Tag[]).map((t) => {
            const Icon = tags[t];
            return (
              <button
                key={t}
                aria-pressed={tag === t}
                onClick={() => setTag(t)}
              >
                <Icon />
                {t}
              </button>
            );
          })}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mark();
          }}
        >
          <input
            aria-label="Decision note"
            maxLength={500}
            placeholder="What did you choose? (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button className="rp-primary" disabled={!ready}>
            <BookmarkPlus />
            Mark moment
          </button>
        </form>
        <small>
          Marking pauses playback. Reopen this same file to restore saved
          moments.
        </small>
        {ready && <SearchFrames video={video} />}
        {error && <p role="alert">{error}</p>}
      </div>
      <aside className="rp-panel">
        <div className="rp-head">
          <h3>Moments ({rows.length})</h3>
          <button disabled={!rows.length} onClick={download}>
            <Download />
            JSON
          </button>
        </div>
        {removed && (
          <div className="rp-head" role="status">
            Removed {clock(removed.seconds)}
            <button
              onClick={() => {
                save([...rows, removed]);
                setRemoved(undefined);
              }}
            >
              Undo
            </button>
          </div>
        )}
        {!rows.length && (
          <p>
            Mark your first decision to start a timeline. Select a timestamp to
            jump back.
          </p>
        )}
        <ol>
          {rows.map((row) => (
            <li key={row.id}>
              <button
                disabled={!ready}
                className="rp-seek"
                onClick={() => {
                  const el = video.current;
                  if (el) {
                    el.pause();
                    el.currentTime = row.seconds;
                  }
                }}
              >
                <Play />
                <time>{clock(row.seconds)}</time>
                <span>
                  {row.tag}
                  {row.note && <small>{row.note}</small>}
                </span>
              </button>
              <button
                aria-label={"Remove " + row.tag + " at " + clock(row.seconds)}
                onClick={() => {
                  setRemoved(row);
                  save(rows.filter((r) => r.id !== row.id));
                }}
              >
                <X />
              </button>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

import { useEffect, useRef, useState, type RefObject } from "react";
import { ScanSearch } from "lucide-react";

// Sample only the central menu, leaving the HUD and ultrawide edges out.
function sample(ctx: CanvasRenderingContext2D, v: HTMLVideoElement) {
  const w = Math.min(v.videoWidth, v.videoHeight * 1.52);
  ctx.drawImage(
    v,
    (v.videoWidth - w) / 2,
    v.videoHeight * 0.09,
    w,
    v.videoHeight * 0.74,
    0,
    0,
    36,
    20,
  );
  return ctx.getImageData(0, 0, 36, 20).data;
}
function distance(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4)
    sum +=
      Math.abs(a[i] - b[i]) +
      Math.abs(a[i + 1] - b[i + 1]) +
      Math.abs(a[i + 2] - b[i + 2]);
  return sum / (a.length * 0.75);
}
function waitFor(v: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const clean = () => {
      clearTimeout(timer);
      v.removeEventListener(event, ok);
      v.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
    };
    function ok() {
      clean();
      resolve();
    }
    function fail() {
      clean();
      reject(Error("Could not read this part of the recording."));
    }
    const timer = setTimeout(fail, 10000);
    signal.addEventListener("abort", fail, { once: true });
    v.addEventListener("error", fail);
    v.addEventListener(event, ok);
  });
}
export default function SearchFrames({
  video,
}: {
  video: RefObject<HTMLVideoElement | null>;
}) {
  const job = useRef<AbortController | null>(null);
  const [results, set] = useState<number[]>([]),
    [status, describe] = useState(""),
    [busy, work] = useState(false);
  useEffect(() => () => job.current?.abort(), []);
  async function scan() {
    const src = video.current;
    if (!src || src.readyState < 2 || !Number.isFinite(src.duration)) {
      describe("Play the recording briefly, then pause at a menu.");
      return;
    }
    src.pause();
    const v = document.createElement("video");
    const canvas = document.createElement("canvas");
    canvas.width = 36;
    canvas.height = 20;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const ctrl = new AbortController();
    job.current = ctrl;
    work(true);
    set([]);
    try {
      const target = sample(ctx, src),
        start = src.currentTime;
      describe("Preparing scan…");
      v.muted = true;
      v.preload = "auto";
      v.src = src.src;
      await waitFor(v, "loadeddata", ctrl.signal);
      const found: number[] = [];
      let last = -100;
      const step = Math.max(3, Math.ceil(v.duration / 900));
      for (let t = 0; t < v.duration; t += step) {
        if (ctrl.signal.aborted) break;
        if (t) {
          v.currentTime = t;
          await waitFor(v, "seeked", ctrl.signal);
        }
        if (distance(target, sample(ctx, v)) < 24) {
          if (t - last > step * 2 && Math.abs(t - start) > step) found.push(t);
          last = t;
        }
        if ((t / step) % 10 === 0) {
          describe("Scanning " + Math.floor((100 * t) / v.duration) + "%");
          set([...found]);
        }
      }
      set(found);
      describe(
        ctrl.signal.aborted
          ? "Stopped"
          : found.length +
              " similar scene starts · sampled every " +
              step +
              "s",
      );
    } catch {
      describe(
        ctrl.signal.aborted
          ? "Stopped"
          : "Could not scan this recording. Try H.264 MP4.",
      );
    } finally {
      v.removeAttribute("src");
      v.load();
      job.current = null;
      work(false);
    }
  }
  return (
    <div className="scan">
      <p>
        Pause on a shop or souvenir menu to find similar scenes by color and
        layout. Check each match before tagging it.
      </p>
      <button onClick={() => (busy ? job.current?.abort() : scan())}>
        <ScanSearch />
        {busy ? "Stop scan" : "Find similar frames"}
      </button>{" "}
      <small role="status">{status}</small>
      <div>
        {results.map((t) => (
          <button
            key={t}
            onClick={() => {
              if (video.current) {
                video.current.pause();
                video.current.currentTime = t;
              }
            }}
          >
            {Math.floor(t / 60)}:{String(t % 60).padStart(2, "0")}
          </button>
        ))}
      </div>
    </div>
  );
}

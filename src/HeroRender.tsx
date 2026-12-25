import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Entry } from "./reference";
import "./hero-render.css";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Valve's own picture or clip, fetched once and then kept on this PC. */
async function load(hero: string, moving: boolean) {
  const type = moving ? "video/webm" : "image/png";
  if (isTauri()) {
    const data = await invoke<ArrayBuffer>("hero_render", { hero, moving });
    return new Blob([data], { type });
  }
  const name = "/reference/renders/" + hero + (moving ? ".webm" : ".png");
  const reply = await fetch(name);
  if (!reply.ok) throw reply.status;
  return new Blob([await reply.arrayBuffer()], { type });
}

/** The hero standing on the page and moving, as on Valve's hero pages. */
export default function HeroRender({ hero }: { hero: Entry }) {
  const [picture, setPicture] = useState<string>();
  const [clip, setClip] = useState<string>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const urls: string[] = [];
    let gone = false;
    const show = (moving: boolean, set: (url: string) => void) =>
      load(hero.key, moving)
        .then((blob) => {
          if (gone) return;
          urls.push(URL.createObjectURL(blob));
          set(urls.at(-1)!);
        })
        .catch(() => {
          // Without the clip the picture stays. Without both, the glow does.
        });
    void show(false, setPicture).then(() => {
      if (!gone && !still()) void show(true, setClip);
    });
    return () => {
      gone = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [hero.key]);
  return (
    <div className="hero-render" data-moving={ready} aria-hidden="true">
      {picture && <img src={picture} alt="" />}
      {clip && (
        <video
          src={clip}
          autoPlay
          loop
          muted
          playsInline
          onPlaying={() => setReady(true)}
        />
      )}
    </div>
  );
}

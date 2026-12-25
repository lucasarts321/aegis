import { useState, type ReactNode } from "react";
import {
  AudioLines,
  Download,
  ChevronDown,
  Radio,
  ScanLine,
  Smartphone,
  Video,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import Gsi from "./Gsi";
import type { Connection } from "./Link";
import type { Update } from "./update";

export function Row({
  icon,
  title,
  text,
  tone,
  children,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  tone: "good" | "warn" | "off";
  children?: ReactNode;
}) {
  return (
    <li className="st-row" data-tone={tone}>
      <span className="st-icon" aria-hidden="true">
        {icon}
      </span>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
      <div className="st-actions">{children}</div>
    </li>
  );
}

export function feedText({ feed }: Connection) {
  if (!isTauri()) return "Available in the Windows app.";
  if (!feed.auto) return "Paused. Your plans use only what you enter.";
  if (feed.signal.problem) return feed.signal.problem;
  if (feed.live) return "Receiving your run.";
  switch (feed.signal.status) {
    case "Waiting for Dota":
      return "Listening. Open Dota 2 from Steam.";
    case "Outside Midway":
      return "Dota is connected. Start a Midway run.";
    case "Mode unconfirmed":
      return "Dota is connected, but I can’t tell if this is Midway.";
    case "Recording paused":
      return "Recording is paused. Resume it under Dota feed details.";
    default:
      return feed.signal.status + ".";
  }
}
// Recording saves frames of a run. Say plainly what it is doing.
export function recordingText({ feed, watch }: Connection) {
  const { review, session, problem } = feed.signal;
  if (!review) return;
  const state =
    review.session && review.session !== session
      ? "Session ended"
      : !watch
        ? "Paused with shop reading"
        : problem
          ? "Waiting for the Dota feed"
          : review.state === "Armed" || review.state === "Ready"
            ? "Starts with your match"
            : review.state;
  return (
    state +
    ". " +
    (review.frames
      ? review.frames.toLocaleString("en-US") +
        (review.frames === 1 ? " frame" : " frames") +
        " saved on this PC, no audio."
      : "Saved on this PC, no audio.")
  );
}

export default function Setup({
  connection,
  update,
  phone,
  voice,
  openPhone,
  openVoice,
}: {
  connection: Connection;
  update: Update;
  phone: { text: string; tone: "good" | "warn" | "off"; sharing: boolean };
  voice: { on: boolean; toggle: () => void };
  openPhone: () => void;
  openVoice: () => void;
}) {
  const { feed, watch, setWatch, recording, chooseRecording } = connection;
  const [details, show] = useState(false);
  const desktop = isTauri();
  const saved = recordingText(connection);
  const unknown = feed.signal.unknown;
  return (
    <section className="setup">
      <header>
        <h1>Setup</h1>
        <p>Everything Aegis connects to.</p>
      </header>
      <ul className="st-list">
        <Row
          icon={<Radio size={20} />}
          title="Dota feed"
          text={feedText(connection)}
          tone={
            !desktop || !feed.auto
              ? "off"
              : feed.signal.problem
                ? "warn"
                : "good"
          }
        >
          {desktop && !feed.live && feed.unconfirmed && (
            <button className="act main" onClick={feed.confirm}>
              Use this session
            </button>
          )}
          {desktop && !feed.auto && (
            <button className="act main" onClick={feed.resume}>
              Resume live sync
            </button>
          )}
        </Row>
        <Row
          icon={<ScanLine size={20} />}
          title="Shop reading"
          text={
            !desktop
              ? "Available in the Windows app."
              : watch
                ? "On. Reads the Dota window while it’s in front."
                : "Paused. It starts again next time you open Aegis."
          }
          tone={!desktop ? "off" : watch ? "good" : "warn"}
        >
          {desktop && feed.auto && !watch && (
            <button className="act main" onClick={() => setWatch(true)}>
              Resume shop reading
            </button>
          )}
        </Row>
        <Row
          icon={<Smartphone size={20} />}
          title="Phone"
          text={phone.text}
          tone={phone.tone}
        >
          <button className="act" onClick={openPhone}>
            {phone.sharing ? "Phone sharing" : "Pair phone"}
          </button>
        </Row>
        <Row
          icon={<AudioLines size={20} />}
          title="Voice"
          text={
            voice.on
              ? "On. Reads each new call aloud."
              : "Off. Turn it on to hear each new call."
          }
          tone={voice.on ? "good" : "off"}
        >
          <button className="act" onClick={openVoice}>
            Voice and speed
          </button>
          <button className="act" onClick={voice.toggle}>
            {voice.on ? "Turn off voice" : "Turn on voice"}
          </button>
        </Row>
        {update.version && (
          <Row
            icon={<Download size={20} />}
            title={"Aegis " + update.version}
            text={
              update.error ||
              (update.ready
                ? "Aegis " + update.ready + " is ready. It takes a few seconds."
                : update.installed
                  ? "Up to date. New versions install when you open Aegis."
                  : "This copy doesn’t update itself. Use the Aegis icon on your desktop.")
            }
            tone={
              update.error || update.ready
                ? "warn"
                : update.installed
                  ? "good"
                  : "off"
            }
          >
            {update.ready && (
              <button
                className="act main"
                disabled={update.busy || !!feed.live}
                title={feed.live ? "Finish your match first" : undefined}
                onClick={update.install}
              >
                {update.busy ? "Updating…" : "Update now"}
              </button>
            )}
          </Row>
        )}
      </ul>
      <details className="st-about">
        <summary>
          More about shop reading <ChevronDown size={16} />
        </summary>
        <p>
          Aegis reads the English shop text in the Dota window on this PC. It
          needs two matching reads before it replaces your offers, and asks you
          to check anything uncertain. Windows may show a border around the
          game. This is experimental and not approved by Valve.
        </p>
        <p>
          During training, Aegis saves a picture of every shop and NPC reward,
          with its advice and what you chose, in a folder on this PC. It keeps
          up to 2 GB. Nothing is uploaded.
        </p>
        <p>
          The Dota feed reports your hero, gold and items. It leaves out most
          augments and some souvenirs, so add those in Edit run if they’re
          missing.
        </p>
        {desktop && (
          <div className="st-extra">
            {feed.auto && watch && (
              <button className="act" onClick={() => setWatch(false)}>
                Pause shop reading
              </button>
            )}
            {feed.live && (
              <button className="act" onClick={feed.resume}>
                Refresh
              </button>
            )}
            {feed.auto && (
              <button className="act" onClick={feed.pause}>
                Pause live sync
              </button>
            )}
            {(recording || !saved) && (
              <button
                className="act"
                onClick={() => chooseRecording(!recording)}
              >
                <Video size={16} aria-hidden="true" />
                {recording ? "Stop recording" : "Record whole matches"}
              </button>
            )}
          </div>
        )}
        {saved && <p>Recording: {saved}</p>}
        {!!unknown.length && <p>Unrecognized IDs: {unknown.join(", ")}</p>}
      </details>
      <button
        className="act st-more"
        aria-expanded={details}
        onClick={() => show(!details)}
      >
        {details ? "Hide Dota feed details" : "Dota feed details"}
        <ChevronDown size={16} />
      </button>
      {details && <Gsi />}
    </section>
  );
}

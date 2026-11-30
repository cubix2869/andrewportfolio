"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useExhibits } from "@/stores/exhibitStore";
import { useChess, statusOf } from "@/stores/chessStore";
import { warmEngine } from "@/lib/engine";
import { useProjectView } from "./ProjectView";
import {
  experience,
  person,
  projects,
  awards,
  piano,
  chess,
} from "@/lib/content";
import {
  REPERTOIRE,
  excerptFor,
  playDemo,
  stopDemo,
  onDemoChange,
} from "@/lib/pianoDemo";
import MiniPlayer from "./MiniPlayer";
import InstaEmbed from "./InstaEmbed";
import { pianoKeys, triggerNote, noteName } from "@/lib/piano";
import { enterCubeMode } from "./CubeHud";
import { useRally } from "@/stores/rallyStore";
import { live } from "@/stores/worldStore";

const toast = (msg: string) =>
  window.dispatchEvent(new CustomEvent("as-toast", { detail: msg }));

/* ------------------------------ hero ------------------------------ */

export function HeroActions() {
  // the cube is played by grabbing it; this is the keyboard and screen-reader way in
  return (
    <button
      className="sr-only sr-only-focusable cube-only"
      onClick={enterCubeMode}
    >
      Play with the Rubik’s cube
    </button>
  );
}

/* ------------------------------ work ------------------------------ */

export function WorkList() {
  return (
    <ul className="project-index">
      {projects.map((p) => (
        <li key={p.slug}>
          <Link
            href={`/projects/${p.slug}/`}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)
                return;
              e.preventDefault();
              useProjectView.getState().open(p.slug);
            }}
          >
            <strong>{p.name}</strong>
            <span>{p.summary}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------ chess ------------------------------ */

export function ChessPanel() {
  const fen = useChess((s) => s.fen);
  const thinking = useChess((s) => s.thinking);
  // the stats step aside only while the camera is leaned in over a game, and come back as it
  // pulls out again
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setPlaying(live.chessZoom > 0.35), 150);
    return () => clearInterval(t);
  }, []);
  useEffect(() => warmEngine(), []);
  return (
    <div className="chess-panel">
      <div
        className="chess-info"
        data-hidden={playing}
        aria-hidden={playing || undefined}
      >
        <dl className="chess-stats">
          {chess.stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
        <h3 className="small-h">Competition history</h3>
        <ul className="chess-history">
          {chess.history.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
        <p className="chess-links">
          <a
            className="text-link"
            href={chess.lichess}
            target="_blank"
            rel="noopener noreferrer"
          >
            My Lichess profile ↗
          </a>
          {chess.article && (
            <a
              className="text-link"
              href={chess.article}
              target="_blank"
              rel="noopener noreferrer"
            >
              The article from the day my streak ended ↗
            </a>
          )}
        </p>
      </div>
      {/* the board speaks for itself; the status is kept for screen readers */}
      <p className="sr-only" role="status" aria-live="polite">
        You play White. {statusOf(fen, thinking)}
      </p>
    </div>
  );
}

/* ------------------------------ piano ------------------------------ */

/** True while the visitor is playing the keyboard (and for a few seconds after the last note). */
function usePianoActive() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const t = setInterval(
      () => setActive(performance.now() - live.playedAt.piano < 5000),
      200,
    );
    return () => clearInterval(t);
  }, []);
  return active;
}

export function PianoPanel() {
  const keys = pianoKeys();
  const playing = usePianoActive();
  useEffect(() => () => stopDemo(), []);
  useEffect(() => {
    if (playing) window.dispatchEvent(new Event("as-pause-music"));
  }, [playing]);
  return (
    <div className="piano-panel">
      <div
        className="piano-media"
        data-hidden={playing}
        aria-hidden={playing || undefined}
      >
        <a
          className="ig-card"
          href={piano.instagram}
          target="_blank"
          rel="noopener noreferrer"
        >
          <span className="ig-head">
            <span className="ig-ring" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="4.2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <circle cx="17.3" cy="6.7" r="1.2" fill="currentColor" />
              </svg>
            </span>
            <span>
              <strong>@{piano.instagramHandle}</strong>
            </span>
          </span>
        </a>
        <div className="ig-grid">
          {piano.posts.map((url, i) => (
            <InstaEmbed
              key={url}
              url={url}
              title={`Andrew playing piano, post ${i + 1}`}
              stats={piano.postStats[url]}
            />
          ))}
        </div>

        <div>
          <h3 className="small-h">Listening to</h3>
          <MiniPlayer />
        </div>
      </div>
      {/* accessible keyboard for screen readers and when 3D is off */}
      <div className="sr-only" role="group" aria-label="Piano keys">
        {keys.map((k) => (
          <button key={k.midi} onClick={() => triggerNote(k.midi)}>
            {noteName(k.midi)}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------ repertoire ------------------------------ */

/** The pieces live in the 3D corridor; this list mirrors them for keyboards and screen readers. */
export function RepertoirePanel() {
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => onDemoChange(setPlaying), []);
  return (
    <ul className="sr-only" aria-label="Repertoire">
      {REPERTOIRE.map((p) => {
        const ex = excerptFor(p);
        const on = !!ex && playing === ex.id;
        return (
          <li key={p}>
            {ex ? (
              <button
                onClick={() => (on ? stopDemo() : playDemo(ex.id))}
                aria-pressed={on}
              >
                {p}
              </button>
            ) : (
              p
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------ badminton ------------------------------ */

export function BadmintonPanel() {
  const you = useRally((s) => s.you);
  const andrew = useRally((s) => s.andrew);
  const winner = useRally((s) => s.winner);
  return (
    <>
      <div className="rally-score" role="status" aria-live="polite">
        <span>
          <small>You</small>
          <strong>{you}</strong>
        </span>
        <span className="rally-sep" aria-hidden="true" />
        <span>
          <small>Andrew</small>
          <strong>{andrew}</strong>
        </span>
        <em data-show={!!winner}>
          {winner === "you"
            ? "Game, you"
            : winner === "andrew"
              ? "Game, Andrew"
              : " "}
        </em>
      </div>
    </>
  );
}

/* ------------------------------ awards ------------------------------ */

export function AwardsList() {
  const groups = [
    { id: "academic", label: "Academic and research" },
    { id: "play", label: "Chess and badminton" },
  ] as const;
  return (
    <div className="awards-groups">
      {groups.map((g) => (
        <div key={g.id}>
          <h3>{g.label}</h3>
          <ul className="awards">
            {awards
              .filter((a) => a.group === g.id)
              .map((a) => (
                <li key={a.id}>
                  <strong>
                    {a.link ? (
                      <a
                        className="text-link"
                        href={a.link}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {a.title} ↗
                      </a>
                    ) : (
                      a.title
                    )}
                  </strong>
                  <small>
                    {a.org}
                    {a.year ? `, ${a.year}` : ""}
                    {a.detail ? `. ${a.detail}` : ""}
                  </small>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ experience ------------------------------ */

export function ArchiveList() {
  const idx = useExhibits((s) => s.archiveIndex);
  return (
    <ul className="archive">
      {experience.map((e, i) => (
        <li key={e.id}>
          <button
            aria-expanded={idx === i}
            aria-controls={`exp-${e.id}`}
            onClick={() => useExhibits.getState().set({ archiveIndex: i })}
          >
            <strong>{e.title}</strong>
          </button>
          <div id={`exp-${e.id}`} hidden={idx !== i}>
            <p>{e.text}</p>
            {e.links && (
              <p className="exp-links">
                {e.links.map((l) => (
                  <a
                    key={l.href}
                    className="text-link"
                    href={l.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {l.label} ↗
                  </a>
                ))}
              </p>
            )}
            {e.embed && idx === i && (
              <InstaEmbed url={e.embed} title={`${e.title} reel`} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------ contact ------------------------------ */

/** An email address: opens the mail app, with a copy button beside it. */
function EmailLink({ email, label }: { email: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <span className="email-row">
      <a href={`mailto:${email}`}>
        <span>{label}</span>
        <small>{email}</small>
      </a>
      <button
        className="copy"
        data-copied={copied}
        aria-label={copied ? `${email} copied` : `Copy ${email}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(email);
            setCopied(true);
          } catch {
            toast(email);
          }
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="ic-copy">
          <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
          <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
        </svg>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="ic-check">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </button>
    </span>
  );
}

export function ContactLinks() {
  const { email, schoolEmail, linkedin, instagram, github, resume } =
    person.links;
  return (
    <div className="contact-links">
      {email && <EmailLink email={email} label="Email" />}
      {schoolEmail && <EmailLink email={schoolEmail} label="School email" />}
      <a href={linkedin} target="_blank" rel="noopener noreferrer">
        <span>LinkedIn</span>
        <small>andrewsong0</small>
      </a>
      {instagram && (
        <a href={instagram} target="_blank" rel="noopener noreferrer">
          <span>Instagram</span>
          <small>@andrewsong0</small>
        </a>
      )}
      {github && (
        <a href={github} target="_blank" rel="noopener noreferrer">
          <span>GitHub</span>
          <small>
            {github.replace(/^https?:\/\/(www\.)?github\.com\//, "")}
          </small>
        </a>
      )}
      {resume && (
        <a href={resume} download>
          <span>Résumé</span>
          <small>PDF</small>
        </a>
      )}
    </div>
  );
}

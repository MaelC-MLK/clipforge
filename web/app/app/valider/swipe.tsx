"use client";

import { useEffect, useRef, useState } from "react";
import { acceptCandidate, deleteCandidate } from "../../actions";

type Moment = { id: string; sourceId: string; sourceTitle: string; start: number; end: number; score: number; title: string; reason: string };

const THRESHOLD = 110; // pixels de glissement pour décider

/** Une carte à la fois : glisser (ou boutons, ou flèches du clavier) à droite pour garder, à gauche pour jeter. */
export function Swipe({ initial }: { initial: Moment[] }) {
  const [list, setList] = useState(initial);
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<"left" | "right" | null>(null);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});
  const [kept, setKept] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const current = list[0];

  async function decide(keep: boolean) {
    if (!current || leaving) return;
    setLeaving(keep ? "right" : "left");
    const result = keep ? await acceptCandidate(current.id) : await deleteCandidate(current.id).then(() => ({}) as { ok?: string; error?: string });
    if (result.error) {
      setMessage(result);
      setLeaving(null);
      setDx(0);
      return;
    }
    if (keep) setKept((k) => k + 1);
    setMessage(keep ? { ok: `« ${current.title} » : clip en préparation.` } : {});
    setTimeout(() => {
      setList((l) => l.slice(1));
      setLeaving(null);
      setDx(0);
    }, 180);
  }

  // Flèches du clavier : même geste qu'au doigt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (e.key === "ArrowRight") decide(true);
      if (e.key === "ArrowLeft") decide(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!current)
    return (
      <p role="status" className="rounded-2xl border border-dashed border-slate-900/15 px-5 py-10 text-center text-sm text-slate-500">
        Tout est validé. {kept > 0 && `${kept} clip${kept > 1 ? "s" : ""} en préparation dans Vidéos prêtes.`}
      </p>
    );

  const offset = leaving === "right" ? 600 : leaving === "left" ? -600 : dx;
  const hint = offset > 30 ? "Garder" : offset < -30 ? "Jeter" : null;

  return (
    <div className="space-y-4">
      <div
        className="card relative touch-pan-y select-none space-y-3 overflow-hidden !p-3"
        style={{ transform: `translateX(${offset}px) rotate(${offset / 25}deg)`, transition: dragging ? "none" : "transform 180ms ease-out" }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("video, button")) return; // les contrôles de la vidéo restent utilisables
          start.current = e.clientX;
          setDragging(true);
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => start.current !== null && setDx(e.clientX - start.current)}
        onPointerUp={() => {
          if (start.current === null) return;
          start.current = null;
          setDragging(false);
          if (dx > THRESHOLD) decide(true);
          else if (dx < -THRESHOLD) decide(false);
          else setDx(0);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDragging(false);
          setDx(0);
        }}
      >
        {hint && (
          <span
            className={`absolute left-1/2 top-6 z-10 -translate-x-1/2 rounded-full px-4 py-1.5 text-sm font-semibold text-white ${hint === "Garder" ? "bg-emerald-500" : "bg-red-500"}`}
          >
            {hint}
          </span>
        )}
        <video
          key={current.id}
          ref={video}
          className="aspect-video w-full rounded-xl bg-black"
          src={`/api/sources/${current.sourceId}/video#t=${current.start.toFixed(1)},${current.end.toFixed(1)}`}
          controls
          playsInline
          preload="metadata"
          // Le moment tourne en boucle, sans déborder sur la suite de la vidéo.
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.currentTime >= current.end) v.currentTime = current.start;
          }}
        />
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 font-semibold">{current.title}</p>
          <span className={`badge ${current.score >= 70 ? "text-emerald-600" : current.score >= 40 ? "text-violet-600" : "text-slate-500"}`}>★ {current.score}</span>
        </div>
        <p className="text-sm text-slate-600">{current.reason}</p>
        <p className="truncate text-xs text-slate-500">
          {Math.round(current.end - current.start)} s · {current.sourceTitle}
        </p>
      </div>

      <div className="flex gap-3">
        <button type="button" className="btn-ghost flex-1 !py-3 text-red-600" disabled={Boolean(leaving)} onClick={() => decide(false)}>
          ✕ Jeter
        </button>
        <button type="button" className="btn flex-1 !py-3" disabled={Boolean(leaving)} onClick={() => decide(true)}>
          ✓ Garder
        </button>
      </div>
      <p className="text-center text-xs text-slate-500">
        {list.length} moment{list.length > 1 ? "s" : ""} à voir · flèches ← → au clavier
      </p>
      {message.error && (
        <p role="alert" className="text-sm text-red-600">
          {message.error}
        </p>
      )}
      {message.ok && (
        <p role="status" className="text-sm text-emerald-600">
          {message.ok}
        </p>
      )}
    </div>
  );
}

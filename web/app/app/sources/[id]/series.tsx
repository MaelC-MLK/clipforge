"use client";

import Link from "next/link";
import { useState } from "react";
import { PROVIDER_DOTS, type Provider, seriesSlots } from "@/lib/publish";
import { scheduleSeries } from "../../../actions";
import { localInput } from "../../clips/[id]/publier/form";

type Clip = { id: string; title: string; start: number; status: string; posts: number };

/** Programmer d'un coup les clips rendus d'une source : comptes, début, rythme, puis un créneau par vidéo. */
export function Series({ clips, accounts }: { clips: Clip[]; accounts: { id: string; provider: Provider; name: string }[] }) {
  // Dans l'ordre de la vidéo d'origine : la partie 1 sort en premier.
  const ready = clips.filter((c) => c.status === "rendered").sort((a, b) => a.start - b.start);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>(() => accounts.map((a) => a.id));
  const [start, setStart] = useState(() => {
    const d = new Date(Date.now() + 3600 * 1000);
    d.setMinutes(0);
    return localInput(d);
  });
  const [mode, setMode] = useState<"daily" | "interval">("daily");
  const [times, setTimes] = useState(["12:00"]);
  const [hours, setHours] = useState(6);
  const [from, setFrom] = useState(8);
  const [to, setTo] = useState(22);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});

  if (ready.length < 2) return null;

  const list = ready.filter((c) => chosen.includes(c.id));
  const slots = start ? seriesSlots(new Date(start), list.length, mode === "daily" ? { mode, times } : { mode, hours, from, to }) : [];
  const fmt = (d: Date) => d.toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  if (!open)
    return (
      <div className="card flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm">
          <span className="font-semibold">{ready.length} vidéos prêtes.</span> <span className="text-slate-500">Programme-les toutes d&apos;un coup, avec un rythme de sortie.</span>
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => {
            // Les rendus finissent pendant que la page est ouverte : la sélection part de l'état du moment.
            setChosen(ready.filter((c) => c.posts === 0).map((c) => c.id));
            setOpen(true);
          }}
        >
          Programmer la série
        </button>
      </div>
    );

  return (
    <section className="card space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Programmer la série</h2>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Fermer
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <div>
            <p className="label">Comptes</p>
            {accounts.length === 0 ? (
              <p className="text-sm text-slate-500">
                Aucun réseau connecté.{" "}
                <Link href="/app/reseaux" className="text-violet-600 hover:underline">
                  Connecter un réseau
                </Link>
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {accounts.map((a) => {
                  const on = selected.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSelected(on ? selected.filter((id) => id !== a.id) : [...selected, a.id])}
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs transition ${on ? "border-violet-400/60 bg-violet-500/15 text-slate-900" : "border-slate-900/10 text-slate-500"}`}
                    >
                      <span className={`h-2 w-2 rounded-full ${PROVIDER_DOTS[a.provider]}`} />
                      {a.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className="label" htmlFor="seriesStart">
              À partir du
            </label>
            <input id="seriesStart" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className="input" />
          </div>

          <div className="space-y-3">
            <p className="label">Rythme</p>
            <div className="flex rounded-xl border border-slate-900/10 bg-slate-900/5 p-1 text-sm">
              {(
                [
                  ["daily", "Chaque jour à heure fixe"],
                  ["interval", "Toutes les X heures"],
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" onClick={() => setMode(v)} className={`flex-1 rounded-lg px-3 py-1.5 transition ${mode === v ? "bg-violet-600 text-white" : "text-slate-500 hover:text-white"}`}>
                  {label}
                </button>
              ))}
            </div>
            {mode === "daily" ? (
              <div className="flex flex-wrap items-center gap-2">
                {times.map((t, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <input
                      type="time"
                      aria-label={`Heure ${i + 1}`}
                      value={t}
                      onChange={(e) => setTimes(times.map((x, j) => (j === i ? e.target.value : x)))}
                      className="input !w-auto"
                    />
                    {times.length > 1 && (
                      <button type="button" aria-label="Retirer cette heure" className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-slate-500 hover:bg-slate-900/5 hover:text-slate-900" onClick={() => setTimes(times.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    )}
                  </span>
                ))}
                {times.length < 6 && (
                  <button type="button" className="btn-ghost !px-3 !py-1.5 text-sm" onClick={() => setTimes([...times, "18:00"])}>
                    + une heure
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                Une vidéo toutes les
                <input type="number" aria-label="Intervalle en heures" min={1} max={48} value={hours} onChange={(e) => setHours(Math.max(1, Number(e.target.value)))} className="input !w-20" />
                h, entre
                <input type="number" aria-label="Heure de début" min={0} max={23} value={from} onChange={(e) => setFrom(Number(e.target.value))} className="input !w-20" />
                h et
                <input type="number" aria-label="Heure de fin" min={0} max={23} value={to} onChange={(e) => setTo(Number(e.target.value))} className="input !w-20" />
                h
              </div>
            )}
          </div>

          <div>
            <label className="label" htmlFor="seriesText">
              Texte ajouté sous le titre de chaque vidéo (facultatif)
            </label>
            <textarea id="seriesText" rows={3} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder="#gaming #clip" className="input" />
            <p className="mt-1 text-xs text-slate-500">Le titre de chaque post est le nom du clip. Sur X, le tout est coupé à 280 caractères.</p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="label !mb-0">
              Ordre de sortie · {list.length} / {ready.length}
            </p>
            <button type="button" className="text-xs text-violet-600 hover:underline" onClick={() => setChosen(chosen.length === ready.length ? [] : ready.map((c) => c.id))}>
              {chosen.length === ready.length ? "Tout décocher" : "Tout cocher"}
            </button>
          </div>
          <ol className="max-h-96 space-y-1 overflow-y-auto pr-1">
            {ready.map((c) => {
              const on = chosen.includes(c.id);
              const slot = on ? slots[list.indexOf(c)] : undefined;
              return (
                <li key={c.id}>
                  <label className={`flex cursor-pointer items-center gap-3 rounded-lg p-1.5 transition ${on ? "bg-slate-900/5" : "opacity-50 hover:opacity-80"}`}>
                    <input type="checkbox" className="h-4 w-4 accent-violet-500" checked={on} onChange={() => setChosen(on ? chosen.filter((id) => id !== c.id) : [...chosen, c.id])} />
                    {/* eslint-disable-next-line @next/next/no-img-element -- miniature servie par notre route, pas d'optimisation utile */}
                    <img src={`/api/clips/${c.id}/thumb`} alt="" className="h-12 w-7 shrink-0 rounded bg-black object-cover" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{c.title}</span>
                      {c.posts > 0 && <span className="text-xs text-slate-500">déjà programmée ou publiée</span>}
                    </span>
                    <span className="shrink-0 text-xs font-medium capitalize text-violet-600">{slot ? fmt(slot) : ""}</span>
                  </label>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-900/10 pt-4">
        <button
          type="button"
          className="btn"
          disabled={pending || list.length === 0 || selected.length === 0 || slots.length !== list.length}
          onClick={async () => {
            setPending(true);
            const r = await scheduleSeries({ items: list.map((c, i) => ({ clipId: c.id, when: slots[i].toISOString() })), accountIds: selected, text });
            setPending(false);
            setMessage(r);
            if (r.ok) setChosen([]);
          }}
        >
          {pending ? "Programmation…" : `Programmer ${list.length} vidéo${list.length > 1 ? "s" : ""}`}
        </button>
        {slots.length > 0 && <span className="text-sm text-slate-500">De {fmt(slots[0])} à {fmt(slots[slots.length - 1])}</span>}
        {message.ok && (
          <span role="status" className="text-sm text-emerald-600">
            {message.ok}{" "}
            <Link href="/app/calendrier" className="underline">
              Ouvrir le calendrier
            </Link>
          </span>
        )}
        {message.error && (
          <span role="alert" className="text-sm text-red-600">
            {message.error}
          </span>
        )}
      </div>
    </section>
  );
}

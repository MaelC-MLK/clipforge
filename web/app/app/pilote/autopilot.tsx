"use client";

import Link from "next/link";
import { useState } from "react";
import { PROVIDER_DOTS, type Provider } from "@/lib/publish";
import { deleteAutopilot, saveAutopilot } from "../../actions";

export type Rule = { mode: "daily"; times: string[] } | { mode: "interval"; hours: number; from: number; to: number };
type Pilot = { id: string; name: string; on: boolean; accountIds: string[]; clipIds: string[]; rule: Rule; text: string };
type Props = {
  initial: Pilot | null;
  label: string; // nom affiché si le pilote n'en a pas
  accounts: { id: string; provider: Provider; name: string }[];
  clips: { id: string; title: string; source: string }[]; // réserve : rendues, jamais publiées
  reservedBy: Record<string, string>; // vidéos choisies par les autres pilotes
  open?: boolean;
  onSaved?: () => void;
};

/** Pilote automatique : une règle de sortie permanente, le worker vide la réserve tout seul (autopilot() dans worker/worker.py). */
export function Autopilot(props: Props) {
  const { initial, accounts, clips, reservedBy } = props;
  const [open, setOpen] = useState(Boolean(props.open));
  const [name, setName] = useState(initial?.name ?? "");
  const [selected, setSelected] = useState(initial?.accountIds ?? (accounts.length === 1 ? [accounts[0].id] : []));
  const [pick, setPick] = useState<"all" | "chosen">(initial?.clipIds.length ? "chosen" : "all");
  const [chosen, setChosen] = useState(initial?.clipIds ?? []);
  const [mode, setMode] = useState<Rule["mode"]>(initial?.rule.mode ?? "daily");
  const [times, setTimes] = useState(initial?.rule.mode === "daily" ? initial.rule.times : ["12:00", "18:00"]);
  const [hours, setHours] = useState(initial?.rule.mode === "interval" ? initial.rule.hours : 6);
  const [from, setFrom] = useState(initial?.rule.mode === "interval" ? initial.rule.from : 8);
  const [to, setTo] = useState(initial?.rule.mode === "interval" ? initial.rule.to : 22);
  const [text, setText] = useState(initial?.text ?? "");
  const [on, setOn] = useState(initial?.on ?? false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});

  // Même choix que le worker : les vidéos cochées, sinon toutes celles qu'aucun autre pilote ne s'est réservées.
  const reserve = pick === "chosen" ? clips.filter((c) => chosen.includes(c.id)).length : clips.filter((c) => !reservedBy[c.id]).length;
  const perDay = mode === "daily" ? times.length : Math.floor((to - from) / (hours || 24)) + 1;
  const days = perDay ? Math.floor(reserve / perDay) : 0;

  async function save(nextOn: boolean) {
    setPending(true);
    const rule = mode === "daily" ? { mode, times } : { mode, hours, from, to };
    const r = await saveAutopilot({ id: initial?.id, name, on: nextOn, accountIds: selected, clipIds: pick === "chosen" ? chosen : null, rule, text });
    if (!r.error) setOn(nextOn);
    setMessage(r);
    setPending(false);
    if (!r.error) props.onSaved?.();
  }

  async function remove() {
    if (!initial || !confirm(`Supprimer « ${name || props.label} » ? Les publications déjà prévues restent dans le calendrier.`)) return;
    setPending(true);
    setMessage(await deleteAutopilot(initial.id));
    setPending(false);
  }

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`h-2.5 w-2.5 rounded-full ${on ? "animate-pulse bg-emerald-500" : "bg-slate-400"}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">
            {name || props.label} {on ? "activé" : "en pause"}
          </h2>
          <p className="text-sm text-slate-500">
            {on
              ? `${perDay} sortie${perDay > 1 ? "s" : ""} par jour, la mieux notée de la réserve d'abord. Réserve : ${reserve} vidéo${reserve > 1 ? "s" : ""}, ${days === 0 ? "moins d'un jour de publications" : `de quoi tenir ${days} jour${days > 1 ? "s" : ""}`}.`
              : "Choisis un rythme une fois : les vidéos jamais publiées partent toutes seules, sans les programmer une à une."}
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Fermer" : "Régler"}
        </button>
        {on ? (
          <button type="button" className="btn-ghost" disabled={pending} onClick={() => save(false)}>
            Mettre en pause
          </button>
        ) : (
          <button type="button" className="btn" disabled={pending} onClick={() => (open ? save(true) : setOpen(true))}>
            Activer
          </button>
        )}
      </div>

      {open && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <div>
              <label className="label" htmlFor={`pilotName-${props.label}`}>
                Nom du pilote
              </label>
              <input id={`pilotName-${props.label}`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Ex. : TikTok gaming" />
            </div>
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
                    const chosen = selected.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        aria-pressed={chosen}
                        onClick={() => setSelected(chosen ? selected.filter((id) => id !== a.id) : [...selected, a.id])}
                        className={`flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs transition ${chosen ? "border-violet-400/60 bg-violet-500/15 text-slate-900" : "border-slate-900/10 text-slate-500"}`}
                      >
                        <span className={`h-2 w-2 rounded-full ${PROVIDER_DOTS[a.provider]}`} />
                        {a.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <fieldset>
              <legend className="label">Vidéos</legend>
              <div className="flex rounded-xl border border-slate-900/10 bg-slate-900/5 p-1 text-sm">
                {(
                  [
                    ["all", "Toutes les autres"],
                    ["chosen", "Celles que je choisis"],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={pick === v} onClick={() => setPick(v)} className={`flex-1 rounded-lg px-3 py-1.5 transition ${pick === v ? "bg-violet-600 text-white" : "text-slate-500 hover:text-slate-900"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {pick === "all" ? (
                <p className="mt-1 text-xs text-slate-500">Toutes les vidéos prêtes, sauf celles choisies pour un autre pilote.</p>
              ) : clips.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Aucune vidéo prête jamais publiée pour l&apos;instant.</p>
              ) : (
                <>
                  <p className="mt-1 text-xs text-slate-500">
                    {chosen.filter((id) => clips.some((c) => c.id === id)).length} sur {clips.length}. Les autres pilotes ne publieront pas ces vidéos.
                  </p>
                  <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-900/10 p-2">
                    {clips.map((c) => (
                      <li key={c.id}>
                        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-slate-900/5">
                          <input
                            type="checkbox"
                            className="h-5 w-5 shrink-0"
                            checked={chosen.includes(c.id)}
                            onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((id) => id !== c.id))}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{c.title}</span>
                            <span className="block truncate text-xs text-slate-500">
                              {c.source}
                              {reservedBy[c.id] && <span className="text-amber-600"> · choisie pour {reservedBy[c.id]}</span>}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </fieldset>
            <div>
              <label className="label" htmlFor={`pilotText-${props.label}`}>
                Texte ajouté sous chaque légende (facultatif)
              </label>
              <textarea id={`pilotText-${props.label}`} rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="@tachaine · lien en bio" className="input" />
              <p className="mt-1 text-xs text-slate-500">Les légendes viennent des textes proposés par Claude pour chaque clip, sinon de son titre.</p>
              {accounts.some((a) => a.provider === "tiktok" && selected.includes(a.id)) && (
                <p className="mt-1 text-xs text-slate-500">
                  TikTok : chaque vidéo arrive en brouillon dans ta boîte de réception TikTok, tu la publies d&apos;un geste dans l&apos;appli (TikTok
                  exige que tu choisisses toi-même la visibilité). 5 brouillons en attente au plus.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <p className="label">Rythme (heure de Paris)</p>
            <div className="flex rounded-xl border border-slate-900/10 bg-slate-900/5 p-1 text-sm">
              {(
                [
                  ["daily", "Chaque jour à heure fixe"],
                  ["interval", "Toutes les X heures"],
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" onClick={() => setMode(v)} className={`flex-1 rounded-lg px-3 py-1.5 transition ${mode === v ? "bg-violet-600 text-white" : "text-slate-500 hover:text-slate-900"}`}>
                  {label}
                </button>
              ))}
            </div>
            {mode === "daily" ? (
              <div className="flex flex-wrap items-center gap-2">
                {times.map((t, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <input type="time" aria-label={`Heure ${i + 1}`} value={t} onChange={(e) => setTimes(times.map((x, j) => (j === i ? e.target.value : x)))} className="input !w-auto" />
                    {times.length > 1 && (
                      <button type="button" aria-label="Retirer cette heure" className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-slate-500 hover:bg-slate-900/5 hover:text-slate-900" onClick={() => setTimes(times.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    )}
                  </span>
                ))}
                {times.length < 6 && (
                  <button type="button" className="btn-ghost !px-3 !py-1.5 text-sm" onClick={() => setTimes([...times, "21:00"])}>
                    + une heure
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                Toutes les
                <input type="number" aria-label="Intervalle en heures" min={1} max={24} value={hours} onChange={(e) => setHours(Number(e.target.value))} className="input !w-20" />
                heures, de
                <input type="number" aria-label="Heure de début" min={0} max={23} value={from} onChange={(e) => setFrom(Number(e.target.value))} className="input !w-20" />
                h à
                <input type="number" aria-label="Heure de fin" min={0} max={23} value={to} onChange={(e) => setTo(Number(e.target.value))} className="input !w-20" />h
              </div>
            )}
            <p className="text-xs text-slate-500">
              Le calendrier est rempli 48 heures à l&apos;avance, toutes les 10 minutes. Un créneau déjà pris par une publication sur ces comptes est
              laissé tel quel, et une vidéo ne sort jamais deux fois.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" disabled={pending} onClick={() => save(true)}>
                {pending ? "Enregistrement…" : on ? "Enregistrer" : "Enregistrer et activer"}
              </button>
              {initial && (
                <button type="button" className="btn-ghost text-red-600" disabled={pending} onClick={remove}>
                  Supprimer ce pilote
                </button>
              )}
            </div>
          </div>
        </div>
      )}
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
    </section>
  );
}

/** Bouton « Ajouter un pilote » : un pilote par chaîne, chacun avec ses comptes et ses vidéos. */
export function NewPilot(props: Omit<Props, "initial" | "open" | "onSaved"> & { first: boolean }) {
  const [open, setOpen] = useState(props.first);
  if (open) return <Autopilot {...props} initial={null} open onSaved={() => setOpen(false)} />;
  return (
    <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>
      + Ajouter un pilote
    </button>
  );
}

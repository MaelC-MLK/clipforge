"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PROVIDER_DOTS, PROVIDERS, type Provider, STATUS_LABELS } from "@/lib/publish";
import { cancelPublication, retryPublication, schedulePublications, updatePublication } from "../../actions";
import { localInput } from "../clips/[id]/publier/form";
import { ConfirmButton } from "../confirm-button";

type Item = {
  id: string;
  clipId: string;
  clipTitle: string;
  provider: Provider;
  account: string;
  at: string;
  status: string;
  postUrl: string | null;
  error: string | null;
  note: string | null;
  sound: string;
  title: string;
  description: string;
};
type Reserve = { id: string; title: string; seconds: number; posts: number };
type Account = { id: string; provider: Provider; name: string };

const COLORS: Record<string, string> = {
  scheduled: "text-slate-700",
  publishing: "text-violet-600",
  published: "text-emerald-600",
  draft_sent: "text-amber-600",
  failed: "text-red-600",
};
const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const duration = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

// eslint-disable-next-line @next/next/no-img-element -- miniature servie par notre route, pas d'optimisation utile
const Thumb = ({ id, className }: { id: string; className: string }) => <img src={`/api/clips/${id}/thumb`} alt="" className={`bg-black object-cover ${className}`} />;

export function Calendar({ items, reserve, accounts }: { items: Item[]; reserve: Reserve[]; accounts: Account[] }) {
  const router = useRouter();
  const [view, setView] = useState<"calendar" | "list">("calendar");
  // Dates et heures dépendent du fuseau du navigateur, inconnu du serveur : rien n'est affiché avant le montage.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [offset, setOffset] = useState(0); // mois affiché, par rapport au mois en cours
  const [day, setDay] = useState<Date | null>(null); // jour ouvert dans le panneau
  const [open, setOpen] = useState<string | null>(null); // publication dépliée
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});

  useEffect(() => {
    // Les statuts changent côté worker : on relit la page régulièrement.
    const timer = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(timer);
  }, [router]);

  if (!mounted) return <div className="card h-96 animate-pulse" />;

  const today = startOfDay(new Date());
  const month = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const selectedDay = day ?? today;
  const onDay = (d: Date) => items.filter((p) => sameDay(new Date(p.at), d)).sort((a, b) => a.at.localeCompare(b.at));
  const inMonth = items.filter((p) => {
    const d = new Date(p.at);
    return d.getMonth() === month.getMonth() && d.getFullYear() === month.getFullYear();
  });
  const count = (...s: string[]) => inMonth.filter((p) => s.includes(p.status)).length;

  // Grille du mois : commence un lundi, cinq ou six semaines.
  const cells: Date[] = [];
  const first = new Date(month);
  first.setDate(1 - ((month.getDay() + 6) % 7));
  for (let i = 0; i < 42; i++) cells.push(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  while (cells.length > 35 && cells[cells.length - 7].getMonth() !== month.getMonth()) cells.splice(-7);

  const done = (r: { ok?: string; error?: string }) => {
    setMessage(r);
    router.refresh();
  };

  const row = (p: Item) => (
    <Publication key={p.id} p={p} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} onDone={done} />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl border border-slate-900/10 bg-slate-900/5 p-1 text-sm">
          {(["calendar", "list"] as const).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 transition ${view === v ? "bg-violet-600 text-white" : "text-slate-500 hover:text-white"}`}>
              {v === "calendar" ? "Calendrier" : "Liste"}
            </button>
          ))}
        </div>
        {view === "calendar" && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="badge text-slate-700">{count("scheduled", "publishing")} programmée{count("scheduled", "publishing") > 1 ? "s" : ""}</span>
            <span className="badge text-emerald-600">{count("published")} publiée{count("published") > 1 ? "s" : ""}</span>
            {count("failed") > 0 && <span className="badge text-red-600">{count("failed")} en échec</span>}
            {count("draft_sent") > 0 && <span className="badge text-amber-600">{count("draft_sent")} brouillon{count("draft_sent") > 1 ? "s" : ""} TikTok</span>}
          </div>
        )}
        {message.ok && (
          <span role="status" className="text-sm text-emerald-600">
            {message.ok}
          </span>
        )}
        {message.error && (
          <span role="alert" className="text-sm text-red-600">
            {message.error}
          </span>
        )}
      </div>

      {view === "list" &&
        (items.length === 0 ? (
          <p className="card text-sm text-slate-500">Aucune publication. Passe par le calendrier ou ouvre une vidéo prête et clique sur « Publier ».</p>
        ) : (
          <ul className="space-y-2">{items.map(row)}</ul>
        ))}

      {view === "calendar" && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="card !p-3 sm:!p-4">
            <div className="mb-3 flex items-center gap-2">
              <h2 className="flex-1 text-lg font-semibold capitalize">{month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</h2>
              {offset !== 0 && (
                <button
                  type="button"
                  className="btn-ghost !px-3 !py-1.5 text-sm"
                  onClick={() => {
                    setOffset(0);
                    setDay(today);
                  }}
                >
                  Aujourd&apos;hui
                </button>
              )}
              <button type="button" className="btn-ghost !px-3 !py-1.5" aria-label="Mois précédent" onClick={() => setOffset(offset - 1)}>
                ←
              </button>
              <button type="button" className="btn-ghost !px-3 !py-1.5" aria-label="Mois suivant" onClick={() => setOffset(offset + 1)}>
                →
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-xs">
              {DAYS.map((d) => (
                <div key={d} className="pb-1 text-center font-medium uppercase tracking-wide text-slate-500">
                  {d}
                </div>
              ))}
              {cells.map((d) => {
                const list = onDay(d);
                const isToday = sameDay(d, today);
                const isSelected = sameDay(d, selectedDay);
                const outside = d.getMonth() !== month.getMonth();
                const past = d < today;
                return (
                  <button
                    key={d.toISOString()}
                    type="button"
                    onClick={() => {
                      setDay(d);
                      setOpen(null);
                    }}
                    aria-label={d.toLocaleDateString("fr-FR", { dateStyle: "full" })}
                    aria-pressed={isSelected}
                    className={`group relative flex min-h-16 flex-col rounded-xl border p-1 text-left transition sm:min-h-28 sm:p-1.5 ${
                      isSelected ? "border-violet-400/70 bg-violet-500/10" : "border-slate-900/5 hover:border-slate-900/20 hover:bg-white/[0.04]"
                    } ${past ? "bg-slate-900/[0.03]" : "bg-white/[0.02]"} ${outside ? "opacity-40" : ""}`}
                  >
                    <span className="flex items-center justify-between">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                          isToday ? "bg-gradient-to-br from-violet-600 to-blue-600 font-bold text-white" : past ? "text-slate-400" : "text-slate-600"
                        }`}
                      >
                        {d.getDate()}
                      </span>
                      {!past && <span className="hidden text-base leading-none text-violet-600 opacity-0 transition group-hover:opacity-100 sm:inline">+</span>}
                    </span>
                    {/* Téléphone : une pastille par publication. Plus large : heure et titre. */}
                    <span className="mt-1 flex flex-wrap gap-0.5 sm:hidden">
                      {list.map((p) => (
                        <span key={p.id} className={`h-1.5 w-1.5 rounded-full ${PROVIDER_DOTS[p.provider]}`} />
                      ))}
                    </span>
                    <span className="mt-1 hidden w-full space-y-0.5 sm:block">
                      {list.slice(0, 3).map((p) => (
                        <span key={p.id} className="flex items-center gap-1 overflow-hidden rounded-md bg-slate-900/5 py-0.5 pr-1">
                          <span className={`h-4 w-0.5 shrink-0 rounded-full ${PROVIDER_DOTS[p.provider]}`} />
                          <span className={`shrink-0 font-medium ${COLORS[p.status] ?? ""}`}>{time(p.at)}</span>
                          <span className="truncate text-slate-500">{p.clipTitle}</span>
                        </span>
                      ))}
                      {list.length > 3 && <span className="block pl-1 text-slate-500">+{list.length - 3} autre{list.length > 4 ? "s" : ""}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              {(Object.keys(PROVIDERS) as Provider[]).map((p) => (
                <span key={p} className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${PROVIDER_DOTS[p]}`} />
                  {PROVIDERS[p]}
                </span>
              ))}
              <span className="text-emerald-600">Heure verte : publié</span>
              <span className="text-amber-600">jaune : brouillon TikTok</span>
              <span className="text-red-600">rouge : échec</span>
            </div>
          </div>

          <aside className="grid items-start gap-4 md:grid-cols-2 xl:sticky xl:top-6 xl:grid-cols-1">
            <section className="card space-y-3">
              <h2 className="font-semibold capitalize">{selectedDay.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</h2>
              {onDay(selectedDay).length === 0 ? (
                <p className="text-sm text-slate-500">Rien de prévu ce jour-là.</p>
              ) : (
                <ul className="space-y-2">{onDay(selectedDay).map(row)}</ul>
              )}
            </section>
            {selectedDay >= today && <Planner key={selectedDay.toISOString()} day={selectedDay} reserve={reserve} accounts={accounts} onDone={done} />}
          </aside>
        </div>
      )}

      {view === "calendar" && items.some((p) => p.status === "failed" || p.status === "draft_sent") && (
        <section className="space-y-2">
          <h2 className="font-semibold">À traiter</h2>
          <ul className="grid gap-2 md:grid-cols-2">{items.filter((p) => p.status === "failed" || p.status === "draft_sent").map(row)}</ul>
        </section>
      )}
    </div>
  );
}

/** Programmer une vidéo de la réserve sur le jour choisi. */
function Planner({ day, reserve, accounts, onDone }: { day: Date; reserve: Reserve[]; accounts: Account[]; onDone: (r: { ok?: string; error?: string }) => void }) {
  const isToday = sameDay(day, new Date());
  const [clip, setClip] = useState<Reserve | null>(null);
  // Aujourd'hui : l'heure pleine suivante. Un autre jour : 18 h, une heure de grande écoute.
  const [hour, setHour] = useState(() => (isToday ? `${String(Math.min(new Date().getHours() + 1, 23)).padStart(2, "0")}:00` : "18:00"));
  const [selected, setSelected] = useState<string[]>(() => accounts.map((a) => a.id));
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);

  const when = () => {
    const [h, m] = hour.split(":").map(Number);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
  };

  return (
    <section className="card space-y-4">
      <h2 className="font-semibold">Programmer une vidéo ce jour</h2>
      {reserve.length === 0 ? (
        <p className="text-sm text-slate-500">
          Aucune vidéo prête.{" "}
          <Link href="/app/fast" className="text-violet-600 hover:underline">
            Crée un fast clip
          </Link>{" "}
          ou tire des clips d&apos;une longue vidéo.
        </p>
      ) : (
        <>
          <div>
            <p className="label">Vidéo de ta réserve</p>
            <div className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1">
              {reserve.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.title}
                  onClick={() => {
                    setClip(c);
                    if (!text || text === clip?.title) setText(c.title);
                  }}
                  className={`relative overflow-hidden rounded-lg text-left ring-2 transition ${clip?.id === c.id ? "ring-violet-400" : "ring-transparent hover:ring-slate-900/20"}`}
                >
                  <Thumb id={c.id} className="aspect-[9/16] w-full" />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-1 pt-4 text-[10px] leading-tight">
                    <span className="line-clamp-2">{c.title}</span>
                    <span className="text-slate-500">{duration(c.seconds)}</span>
                  </span>
                  {c.posts > 0 && <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-[10px] text-slate-600">déjà publiée</span>}
                </button>
              ))}
            </div>
          </div>

          {clip && (
            <>
              <div className="grid grid-cols-[auto_1fr] items-end gap-3">
                <div>
                  <label className="label" htmlFor="planHour">
                    Heure
                  </label>
                  <input id="planHour" type="time" value={hour} onChange={(e) => setHour(e.target.value)} className="input" />
                </div>
                <p className="pb-2 text-xs text-slate-500">Heure de ton fuseau. Une heure passée publie tout de suite.</p>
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
                      const on = selected.includes(a.id);
                      return (
                        <button
                          key={a.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setSelected(on ? selected.filter((id) => id !== a.id) : [...selected, a.id])}
                          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${on ? "border-violet-400/60 bg-violet-500/15 text-slate-900" : "border-slate-900/10 text-slate-500"}`}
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
                <label className="label" htmlFor="planText">
                  Texte du post (le même partout)
                </label>
                <textarea id="planText" rows={3} maxLength={2200} value={text} onChange={(e) => setText(e.target.value)} className="input" />
                <p className="mt-1 text-xs text-slate-500">Titre YouTube : le nom de la vidéo. Sur X, coupé à 280 caractères.</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn"
                  disabled={pending || selected.length === 0 || !hour}
                  onClick={async () => {
                    setPending(true);
                    const r = await schedulePublications({
                      clipId: clip.id,
                      accountIds: selected,
                      when: when().toISOString(),
                      texts: { tiktok: text, instagram: text, youtubeTitle: clip.title, youtubeDescription: text, x: text.slice(0, 280) },
                      tiktokSound: "",
                    });
                    setPending(false);
                    onDone(r);
                    if (r.ok) setClip(null);
                  }}
                >
                  {pending ? "Envoi…" : `Programmer à ${hour}`}
                </button>
                <Link href={`/app/clips/${clip.id}/publier?quand=${encodeURIComponent(when().toISOString())}`} className="text-sm text-violet-600 hover:underline">
                  Textes par réseau et Claude →
                </Link>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** Une publication : résumé cliquable, détails et actions une fois dépliée. */
function Publication({ p, open, onToggle, onDone }: { p: Item; open: boolean; onToggle: () => void; onDone: (r: { ok?: string; error?: string }) => void }) {
  const [editing, setEditing] = useState<{ id: string; when: string; title: string; description: string } | null>(null);
  const online = p.status === "published" || p.status === "draft_sent";

  return (
    <li className={`overflow-hidden rounded-xl border transition ${open ? "border-violet-400/40 bg-white/[0.04]" : "border-slate-900/10 bg-white/[0.02]"}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-2 text-left hover:bg-white/[0.03]">
        <Thumb id={p.clipId} className="h-14 w-8 shrink-0 rounded-md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{p.clipTitle}</span>
          <span className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className={`h-2 w-2 shrink-0 rounded-full ${PROVIDER_DOTS[p.provider]}`} />
            <span className="truncate">{p.account}</span>
          </span>
          <span className="text-xs text-slate-500">{new Date(p.at).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
        </span>
        <span className={`badge shrink-0 ${COLORS[p.status] ?? ""}`}>{STATUS_LABELS[p.status] ?? p.status}</span>
      </button>

      {open && (
        <div className="space-y-2 border-t border-slate-900/10 p-3">
          {p.status === "failed" && (
            <p role="alert" className="text-sm text-red-600">
              {p.error} Tu peux télécharger le clip et le publier à la main.
            </p>
          )}
          {p.status === "draft_sent" && (
            <p className="text-sm text-amber-600">
              À finir dans l&apos;appli TikTok : ouvre la notification, {p.sound ? `ajoute le son « ${p.sound} »` : "vérifie la vidéo"} et publie.
            </p>
          )}
          {p.status === "scheduled" && p.sound && <p className="text-xs text-slate-500">Partira en brouillon TikTok, son à ajouter : « {p.sound} ».</p>}
          {p.note && <p className="text-xs text-slate-500">{p.note}</p>}
          {p.description && !editing && <p className="line-clamp-3 whitespace-pre-line text-xs text-slate-500">{p.description}</p>}
          <div className="flex flex-wrap gap-2">
            {p.postUrl && (
              <a className="btn-ghost" href={p.postUrl} target="_blank" rel="noreferrer">
                Voir le post
              </a>
            )}
            {p.status === "failed" && (
              <>
                <button type="button" className="btn-ghost" onClick={async () => onDone(await retryPublication(p.id))}>
                  Réessayer
                </button>
                <a className="btn-ghost" href={`/api/clips/${p.clipId}/video?dl=1`}>
                  Télécharger
                </a>
              </>
            )}
            {p.status === "scheduled" && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setEditing(editing ? null : { id: p.id, when: localInput(new Date(p.at)), title: p.title, description: p.description })}
              >
                {editing ? "Fermer" : "Modifier"}
              </button>
            )}
            {p.status !== "publishing" && (
              <ConfirmButton
                confirm={online ? `Reste en ligne sur ${PROVIDERS[p.provider]}. Retirer ?` : "Confirmer ?"}
                onConfirm={async () => {
                  await cancelPublication(p.id);
                  onDone({ ok: p.status === "scheduled" ? "Publication annulée." : "Publication retirée de Hooklip." });
                }}
              >
                {p.status === "scheduled" ? "Annuler" : online ? "Retirer de Hooklip" : "Supprimer"}
              </ConfirmButton>
            )}
          </div>
          {editing && (
            <div className="space-y-3 border-t border-slate-900/10 pt-3">
              <div>
                <label className="label" htmlFor={`when-${p.id}`}>
                  Date et heure (ton fuseau horaire)
                </label>
                <input id={`when-${p.id}`} type="datetime-local" value={editing.when} onChange={(e) => setEditing({ ...editing, when: e.target.value })} className="input" />
              </div>
              {p.provider === "youtube" && (
                <div>
                  <label className="label" htmlFor={`title-${p.id}`}>
                    Titre (100 caractères au plus)
                  </label>
                  <input id={`title-${p.id}`} maxLength={100} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className="input" />
                </div>
              )}
              <div>
                <label className="label" htmlFor={`description-${p.id}`}>
                  {p.provider === "youtube" ? "Description" : "Légende"}
                </label>
                <textarea
                  id={`description-${p.id}`}
                  rows={4}
                  maxLength={p.provider === "youtube" ? 4000 : p.provider === "x" ? 280 : 2200}
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="input"
                />
              </div>
              <button
                type="button"
                className="btn"
                disabled={!editing.when}
                onClick={async () => {
                  const r = await updatePublication({ ...editing, when: new Date(editing.when).toISOString() });
                  if (r.ok) setEditing(null);
                  onDone(r);
                }}
              >
                Enregistrer
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

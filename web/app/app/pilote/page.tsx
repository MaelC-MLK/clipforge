import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isProvider } from "@/lib/publish";
import { Autopilot, NewPilot, type Rule } from "./autopilot";

export default async function PilotPage() {
  const user = await requireUser();
  const [accounts, pilots, reserve] = await Promise.all([
    db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    db.autopilot.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    // Même réserve que le worker : rendue, jamais publiée, pas en attente d'un client.
    db.clip.findMany({
      where: { userId: user.id, status: "rendered", publications: { none: {} }, OR: [{ review: null }, { review: "approved" }] },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { id: true, title: true, source: { select: { title: true } } },
    }),
  ]);
  const usable = accounts.flatMap((a) => (isProvider(a.provider) ? [{ id: a.id, provider: a.provider, name: a.name }] : []));
  const clips = reserve.map((c) => ({ id: c.id, title: c.title, source: c.source.title }));
  // Pour chaque pilote : les vidéos réservées par les autres (clip → nom du pilote).
  const label = (i: number) => pilots[i].name || `Pilote ${i + 1}`;
  const reservedBy = (id: string) =>
    Object.fromEntries(pilots.flatMap((p, i) => (p.id === id ? [] : (p.clipIds ?? []).map((c) => [c, label(i)]))));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Pilote automatique</h1>
        <p className="mt-1 text-sm text-slate-500">
          Choisis un rythme une fois : les vidéos jamais publiées partent toutes seules, la mieux notée d&apos;abord. Plusieurs chaînes ? Crée un
          pilote par chaîne et choisis ses vidéos. Les publications prévues apparaissent dans le calendrier.
        </p>
      </div>
      {pilots.map((p, i) => (
        <Autopilot
          key={p.id}
          label={label(i)}
          initial={{ id: p.id, name: p.name, on: p.on, accountIds: p.accountIds, clipIds: p.clipIds ?? [], rule: p.rule as Rule, text: p.text }}
          accounts={usable}
          clips={clips}
          reservedBy={reservedBy(p.id)}
          open={pilots.length === 1}
        />
      ))}
      <NewPilot accounts={usable} clips={clips} reservedBy={reservedBy("")} label={`Pilote ${pilots.length + 1}`} first={pilots.length === 0} />
    </div>
  );
}

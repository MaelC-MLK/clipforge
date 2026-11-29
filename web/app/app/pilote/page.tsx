import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isProvider } from "@/lib/publish";
import { Autopilot, type Rule } from "./autopilot";

export default async function PilotPage() {
  const user = await requireUser();
  const [accounts, pilot, reserve] = await Promise.all([
    db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    db.autopilot.findUnique({ where: { userId: user.id } }),
    // Même réserve que le worker : rendue, jamais publiée, pas en attente d'un client.
    db.clip.count({ where: { userId: user.id, status: "rendered", publications: { none: {} }, OR: [{ review: null }, { review: "approved" }] } }),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Pilote automatique</h1>
        <p className="mt-1 text-sm text-slate-500">
          Choisis un rythme une fois : les vidéos jamais publiées partent toutes seules, la mieux notée d&apos;abord. Les publications prévues
          apparaissent dans le calendrier.
        </p>
      </div>
      <Autopilot
        initial={pilot && { on: pilot.on, accountIds: pilot.accountIds, rule: pilot.rule as Rule, text: pilot.text }}
        accounts={accounts.flatMap((a) => (isProvider(a.provider) ? [{ id: a.id, provider: a.provider, name: a.name }] : []))}
        reserve={reserve}
        open
      />
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { usesSubscription } from "@/lib/claude";
import { estimateAnalysisUsd, monthSpentUsd } from "@/lib/cost";
import { sanitizeEdit } from "@/lib/edit";
import { isProvider } from "@/lib/publish";
import { listMusic, listReadySources, listTemplates, sourceState } from "@/lib/storage";
import { Editor } from "./editor";

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const source = await db.source.findFirst({ where: { id, userId: user.id, status: { in: ["ready", "purged"] } } });
  if (!source) notFound();

  return (
    <div className="space-y-4">
      <Link href="/app/sources" className="-my-2 inline-block py-2 text-sm text-slate-500 hover:text-slate-700">
        ← Mes sources
      </Link>
      <h1 className="page-title truncate">{source.title}</h1>
      <Editor
        purged={source.status === "purged"}
        sourceId={source.id}
        duration={source.duration ?? 0}
        initial={await sourceState(user.id, source.id)}
        estimateUsd={estimateAnalysisUsd(source.duration ?? 0)}
        subscription={usesSubscription(user)}
        budgetLeftUsd={Math.max(user.monthlyBudgetUsd - (await monthSpentUsd(user.id)), 0)}
        musicFiles={await listMusic(user.id)}
        sources={(await listReadySources(user.id)).filter((s) => s.id !== source.id)}
        accounts={(await db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } })).flatMap((a) =>
          isProvider(a.provider) ? [{ id: a.id, provider: a.provider, name: a.name }] : [],
        )}
        brandId={user.brandTemplateId}
        templates={(await listTemplates(user.id)).map((t) => ({ id: t.id, name: t.name, edit: sanitizeEdit(t.edit) }))}
      />
    </div>
  );
}

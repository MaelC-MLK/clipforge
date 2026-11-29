import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listLibrary } from "@/lib/storage";
import { Library } from "../library";
import { Watches } from "./watches";

export default async function SourcesPage() {
  const user = await requireUser();
  const [library, watches] = await Promise.all([
    listLibrary(user.id),
    db.watch.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, include: { _count: { select: { sources: true } } } }),
  ]);
  return (
    <Library
      view="sources"
      initial={library}
      extra={<Watches
        initial={watches.map((w) => ({
          id: w.id,
          platform: w.platform,
          name: w.name,
          clips: w.clips,
          checkedAt: w.checkedAt?.toISOString() ?? null,
          error: w.error,
          imported: w._count.sources,
        }))}
      />}
    />
  );
}

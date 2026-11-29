import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { UploadForm, UrlForm } from "../library";

/** Faire entrer une longue vidéo dans Hooklip : par un lien ou un fichier. Elle arrive ensuite dans Mes sources. */
export default async function ImportPage() {
  await requireUser();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Importer</h1>
        <p className="mt-1 text-sm text-slate-500">
          Un live, une VOD ou un reportage. La vidéo arrive dans{" "}
          <Link href="/app/sources" className="text-violet-600 hover:underline">
            Mes sources
          </Link>
          , où tu en tires des clips.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <UrlForm />
        <UploadForm />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Link href="/app/chaines" className="card block transition hover:-translate-y-0.5">
          <p className="font-semibold">Chaînes suivies →</p>
          <p className="mt-1 text-sm text-slate-500">Chaque nouvelle vidéo d&apos;une chaîne YouTube ou Twitch est importée et découpée toute seule.</p>
        </Link>
        <Link href="/app/fast" className="card block transition hover:-translate-y-0.5">
          <p className="font-semibold">Vidéo courte déjà montée ? →</p>
          <p className="mt-1 text-sm text-slate-500">Passe par Fast clip : titre, deux ou trois réglages, programmation.</p>
        </Link>
      </div>
      <p className="text-xs text-slate-500">Rappel : n&apos;importe que du contenu dont tu détiens les droits ou l&apos;autorisation du créateur.</p>
    </div>
  );
}

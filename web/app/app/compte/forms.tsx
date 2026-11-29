"use client";

import { useRouter } from "next/navigation";
import { useActionState, useTransition } from "react";
import { MIN_PASSWORD } from "@/lib/upload";
import { changePassword, deleteYoutubeCookies, removeKey, saveAccount, saveKey, saveYoutubeCookies, setWeeklyDigest, type FormState } from "../../actions";

function Message({ state }: { state: FormState }) {
  if (state.error) return <p role="alert" className="text-sm text-red-600">{state.error}</p>;
  if (state.ok) return <p role="status" className="text-sm text-emerald-600">{state.ok}</p>;
  return null;
}

export function KeyForm({ hasKey }: { hasKey: boolean }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(saveKey, {});
  return (
    <form action={action} className="mt-4 max-w-md space-y-3">
      <div>
        <label className="label" htmlFor="key">
          {hasKey ? "Remplacer par une nouvelle clé" : "Ta clé API Claude"}
        </label>
        <input id="key" name="key" type="password" required autoComplete="off" placeholder="sk-ant-…" className="input" />
      </div>
      <Message state={state} />
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Vérification auprès d'Anthropic…" : hasKey ? "Remplacer la clé" : "Enregistrer la clé"}
        </button>
        {hasKey && (
          <button
            type="button"
            className="btn-ghost"
            onClick={async () => {
              if (!confirm("Retirer la clé de Hooklip ? L'analyse par Claude et les textes de publication seront désactivés.")) return;
              await removeKey();
              router.refresh();
            }}
          >
            Retirer la clé
          </button>
        )}
      </div>
    </form>
  );
}

export function AccountForm({ budget, purgeDays }: { budget: number; purgeDays: number | null }) {
  const [state, action, pending] = useActionState(saveAccount, {});
  return (
    <form action={action} className="mt-4 max-w-md space-y-3">
      <div>
        <label className="label" htmlFor="budget">
          Budget Claude mensuel ($)
        </label>
        <input id="budget" name="budget" type="number" min="0" max="10000" step="any" required defaultValue={budget} className="input" />
        <p className="mt-1 text-xs text-slate-500">Au-delà, Hooklip refuse de lancer de nouveaux appels à Claude jusqu&apos;au mois suivant.</p>
      </div>
      <div>
        <label className="label" htmlFor="purge">
          Supprimer les fichiers des sources après (jours)
        </label>
        <input id="purge" name="purge" type="number" min="1" max="3650" step="1" defaultValue={purgeDays ?? ""} placeholder="Jamais" className="input" />
        <p className="mt-1 text-xs text-slate-500">
          Libère le stockage : la vidéo d&apos;origine est supprimée, les clips déjà rendus restent téléchargeables et publiables. Un clip d&apos;une
          source supprimée ne peut plus être refait. Vide : rien n&apos;est supprimé automatiquement.
        </p>
      </div>
      <Message state={state} />
      <button className="btn" disabled={pending}>
        Enregistrer
      </button>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, {});
  return (
    <form action={action} className="mt-4 max-w-md space-y-3">
      <div>
        <label className="label" htmlFor="current">
          Mot de passe actuel
        </label>
        <input id="current" name="current" type="password" required autoComplete="current-password" className="input" />
      </div>
      <div>
        <label className="label" htmlFor="next">
          Nouveau mot de passe ({MIN_PASSWORD} caractères au moins)
        </label>
        <input id="next" name="next" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" className="input" />
      </div>
      <Message state={state} />
      <button className="btn" disabled={pending}>
        Changer le mot de passe
      </button>
    </form>
  );
}

export function YoutubeCookiesForm({ saved }: { saved: boolean }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(saveYoutubeCookies, {});
  return (
    <form action={action} className="mt-4 max-w-md space-y-3">
      <input name="cookies" type="file" accept=".txt,text/plain" required className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900/10 file:px-3 file:py-2 file:text-slate-800" />
      <Message state={state} />
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Envoi…" : saved ? "Remplacer les cookies" : "Enregistrer les cookies"}
        </button>
        {saved && (
          <button
            type="button"
            className="btn-ghost"
            onClick={async () => {
              if (!confirm("Retirer les cookies YouTube du serveur ?")) return;
              await deleteYoutubeCookies();
              router.refresh();
            }}
          >
            Retirer
          </button>
        )}
      </div>
    </form>
  );
}

/** Résumé de la semaine par email, envoyé par le worker le lundi matin. */
export function DigestToggle({ on, mail }: { on: boolean; mail: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="space-y-1">
      <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={on} disabled={pending} onChange={(e) => start(() => setWeeklyDigest(e.target.checked))} />
        Recevoir le résumé de la semaine par email, le lundi matin : vues, meilleur post, réserve et échecs
      </label>
      <p className="text-xs text-slate-500">
        Les échecs de publication sont aussi envoyés par email dès qu&apos;ils arrivent.
        {!mail && " Aucun serveur d'envoi n'est configuré sur cette instance pour l'instant : rien ne part."}
      </p>
    </div>
  );
}

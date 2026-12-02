"use client";

import { type Creator, PRIVACY_LABELS } from "@/lib/tiktok";

export type TikTokChoice = {
  privacy: string; // vide tant que l'utilisateur n'a pas choisi : TikTok interdit une valeur par défaut
  comment: boolean;
  duet: boolean;
  stitch: boolean;
  commercial: boolean;
  brandOrganic: boolean;
  brandedContent: boolean;
};

/** Valeur de visibilité qui envoie la vidéo en brouillon dans la boîte de réception TikTok. */
export const TIKTOK_DRAFT = "DRAFT";

export const NO_CHOICE: TikTokChoice = { privacy: "", comment: false, duet: false, stitch: false, commercial: false, brandOrganic: false, brandedContent: false };

type Problem = { accountId: string; error: string };
const isCreator = (c: Creator | Problem): c is Creator => !("error" in c);

/** Ce qui empêche encore de publier sur TikTok, ou null. */
export function tiktokBlocker(creators: (Creator | Problem)[], seconds: number, choice: TikTokChoice, draft: boolean): string | null {
  if (creators.some((c) => !isCreator(c))) return "Un compte TikTok choisi ne peut pas publier pour le moment.";
  if (creators.some((c) => isCreator(c) && c.maxSeconds && seconds > c.maxSeconds)) return "Ce clip est trop long pour ce compte TikTok.";
  if (draft) return null;
  if (!choice.privacy) return "TikTok : choisis qui peut voir la vidéo.";
  if (choice.commercial && !choice.brandOrganic && !choice.brandedContent) return "TikTok : indique pour qui est le contenu commercial.";
  return null;
}

/** Réglages de publication directe exigés par TikTok : compte visible, visibilité sans valeur par défaut, interactions, contenu commercial. */
export function TikTokSettings(props: {
  creators: (Creator | Problem)[]; // comptes TikTok cochés
  seconds: number;
  value: TikTokChoice;
  onChange: (v: TikTokChoice) => void;
}) {
  const { creators, value, onChange } = props;
  const draft = value.privacy === TIKTOK_DRAFT;
  const ok = creators.filter(isCreator);
  const options = Object.keys(PRIVACY_LABELS).filter((p) => ok.length > 0 && ok.every((c) => c.privacyOptions.includes(p)));
  const set = (patch: Partial<TikTokChoice>) => onChange({ ...value, ...patch });
  const check = (key: "comment" | "duet" | "stitch", label: string, off: boolean) => (
    <label className={`flex min-h-10 items-center gap-2.5 text-sm ${off ? "text-slate-400" : "cursor-pointer"}`}>
      <input type="checkbox" className="h-5 w-5" disabled={off} checked={!off && value[key]} onChange={(e) => set({ [key]: e.target.checked })} />
      <span>
        {label}
        {off && <span className="block text-xs">Désactivé dans les réglages de ton compte TikTok.</span>}
      </span>
    </label>
  );

  return (
    <div className="space-y-4">
      {creators.map((c) =>
        isCreator(c) ? (
          <div key={c.accountId} className="flex items-center gap-2.5 text-sm">
            {c.avatar ? (
              // Photo de profil servie par TikTok : pas de passage par next/image.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.avatar} alt="" className="h-8 w-8 rounded-full" referrerPolicy="no-referrer" />
            ) : (
              <span className="h-8 w-8 rounded-full bg-slate-900/10" />
            )}
            <span>
              Publié sur le compte TikTok <span className="font-medium">{c.nickname}</span>
            </span>
            {c.maxSeconds && props.seconds > c.maxSeconds && (
              <span role="alert" className="text-red-600">
                · Ce clip dure {Math.round(props.seconds)} s, ce compte accepte {c.maxSeconds} s au plus.
              </span>
            )}
          </div>
        ) : (
          <p key={c.accountId} role="alert" className="text-sm text-red-600">
            {c.error}
          </p>
        ),
      )}

      {ok.length > 0 && (
        <div>
          <label className="label" htmlFor="tiktok-privacy">
            Qui peut voir cette vidéo
          </label>
          <select
            id="tiktok-privacy"
            className="input"
            value={value.privacy}
            onChange={(e) => set(e.target.value === TIKTOK_DRAFT ? { ...NO_CHOICE, privacy: TIKTOK_DRAFT } : { privacy: e.target.value })}
          >
            <option value="" disabled>
              Choisir…
            </option>
            {options.map((p) => (
              <option key={p} value={p} disabled={p === "SELF_ONLY" && value.brandedContent}>
                {PRIVACY_LABELS[p]}
                {p === "SELF_ONLY" && value.brandedContent ? " (impossible pour un contenu de marque)" : ""}
              </option>
            ))}
            <option value={TIKTOK_DRAFT}>Brouillon : je finis dans l&apos;appli TikTok</option>
          </select>
          {draft && (
            <p className="mt-1 text-xs text-slate-500">
              La vidéo arrive dans ta boîte de réception TikTok : tu choisis la visibilité, le son et les autres réglages dans l&apos;appli,
              puis tu publies. 5 brouillons en attente au plus.
            </p>
          )}
        </div>
      )}
      {!draft && ok.length > 0 && (
          <>

            <fieldset>
              <legend className="label">Autoriser les utilisateurs à</legend>
              {check("comment", "Commenter", ok.some((c) => c.commentDisabled))}
              {check("duet", "Faire un duo", ok.some((c) => c.duetDisabled))}
              {check("stitch", "Faire un stitch", ok.some((c) => c.stitchDisabled))}
            </fieldset>

            <fieldset className="space-y-2">
              <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={value.commercial}
                  onChange={(e) => set(e.target.checked ? { commercial: true } : { commercial: false, brandOrganic: false, brandedContent: false })}
                />
                Divulguer le contenu de la vidéo
              </label>
              <p className="text-xs text-slate-500">Active cette option si la vidéo fait la promotion d&apos;une marque, d&apos;un produit ou d&apos;un service.</p>
              {value.commercial && (
                <div className="space-y-1 pl-2">
                  <label className="flex min-h-10 cursor-pointer items-start gap-2.5 text-sm">
                    <input type="checkbox" className="mt-0.5 h-5 w-5" checked={value.brandOrganic} onChange={(e) => set({ brandOrganic: e.target.checked })} />
                    <span>
                      Ta marque
                      <span className="block text-xs text-slate-500">Tu fais la promotion de toi-même ou de ta propre activité.</span>
                    </span>
                  </label>
                  <label className="flex min-h-10 cursor-pointer items-start gap-2.5 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5"
                      checked={value.brandedContent}
                      onChange={(e) =>
                        set({ brandedContent: e.target.checked, privacy: e.target.checked && value.privacy === "SELF_ONLY" ? "" : value.privacy })
                      }
                    />
                    <span>
                      Contenu de marque
                      <span className="block text-xs text-slate-500">Tu fais la promotion d&apos;une autre marque ou d&apos;un tiers.</span>
                    </span>
                  </label>
                  {value.brandedContent ? (
                    <p className="text-xs text-slate-600">Ta vidéo sera étiquetée « Partenariat rémunéré ».</p>
                  ) : value.brandOrganic ? (
                    <p className="text-xs text-slate-600">Ta vidéo sera étiquetée « Contenu promotionnel ».</p>
                  ) : (
                    <p className="text-xs text-amber-600">Choisis au moins une option : pour ta marque, pour un tiers, ou les deux.</p>
                  )}
                </div>
              )}
            </fieldset>
          </>
      )}
    </div>
  );
}

/** Phrase d'accord exigée par TikTok, juste avant le bouton de publication. */
export function TikTokDeclaration({ branded }: { branded: boolean }) {
  const link = "text-violet-600 underline";
  return (
    <p className="text-xs text-slate-500">
      En publiant sur TikTok, tu acceptes{" "}
      {branded && (
        <>
          la{" "}
          <a className={link} href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer">
            Politique relative au contenu de marque
          </a>{" "}
          et{" "}
        </>
      )}
      la{" "}
      <a className={link} href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">
        Confirmation d&apos;utilisation de la musique
      </a>{" "}
      de TikTok.
    </p>
  );
}

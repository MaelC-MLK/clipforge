"use server";

import { createHash, randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, destroySession, isOwner, requireUser, signupsOpen } from "@/lib/auth";
import { checkKey, generateClipMeta, generateHooks, usesSubscription } from "@/lib/claude";
import { costUsd, estimateAnalysisUsd, monthSpentUsd } from "@/lib/cost";
import { decrypt, encrypt } from "@/lib/crypto";
import { db } from "@/lib/db";
import { abs, listMusic, storageError, YOUTUBE_COOKIES } from "@/lib/storage";
import { emailHtml, mailConfigured, sendMail } from "@/lib/mail";
import { APP_URL } from "@/lib/oauth";
import { DEFAULT_EDIT, type Edit, MAX_PARTS, MIN_PART_SECONDS, sanitizeEdit, sanitizeWords, splitParts, type Word } from "@/lib/edit";
import { hashPassword, MAX_PASSWORD, MIN_PASSWORD, verifyPassword } from "@/lib/password";
import { type ClipMeta, DAILY_LIMITS, isProvider, PROVIDERS } from "@/lib/publish";
import { MAX_CLIP_SECONDS } from "@/lib/upload";
import { channelPage, MAX_WATCHES } from "@/lib/watch";
import { isPushEndpoint, privateUrlError } from "@/lib/net";
import { findReviewLink, REVIEW_DAYS } from "@/lib/review";
import { cleanTikTokSettings } from "@/lib/tiktok";
import { type Category, EVERY_HOURS, isNichePlatform, LANGUAGES, MAX_NICHES, NICHE_PLATFORMS, searchCategories, twitchConfigured } from "@/lib/niches";

export type FormState = { error?: string; ok?: string };

// shortcut: compteur en mémoire, remis à zéro au redémarrage et non partagé entre instances.
// À remplacer par une table Postgres si le web tourne sur plusieurs serveurs.
const attempts = new Map<string, { count: number; reset: number }>();
async function tooManyAttempts(): Promise<boolean> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || a.reset < now) {
    attempts.set(ip, { count: 1, reset: now + 60_000 });
    return false;
  }
  return ++a.count > 5;
}

async function validateKey(key: string): Promise<string | null> {
  if (!key.startsWith("sk-ant-")) return "Cette clé ne ressemble pas à une clé API Claude (sk-ant-…).";
  const result = await checkKey(key);
  if (result === "invalid") return "Clé refusée par Anthropic. Vérifie qu'elle est active.";
  if (result === "error") return "Impossible de joindre Anthropic pour vérifier la clé. Réessaie dans un instant.";
  return null;
}

const NO_KEY = "Ajoute d'abord ta clé API Claude dans Compte.";

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  if (!signupsOpen()) return { error: "Les inscriptions sont fermées pour le moment." };
  if (await tooManyAttempts()) return { error: "Trop de tentatives. Réessaie dans une minute." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (email.length > 200 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Adresse email invalide." };
  if (password.length < MIN_PASSWORD) return { error: `Le mot de passe doit faire au moins ${MIN_PASSWORD} caractères.` };
  if (password.length > MAX_PASSWORD) return { error: "Mot de passe trop long." };
  if (password !== String(form.get("confirm") ?? "")) return { error: "Les deux mots de passe ne sont pas identiques." };
  if (await db.user.findUnique({ where: { email } })) return { error: "Un compte existe déjà avec cet email. Connecte-toi." };

  const user = await db.user.create({ data: { email, passwordHash: await hashPassword(password) } });
  await createSession(user.id);
  redirect("/app/compte?bienvenue=1");
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  if (await tooManyAttempts()) return { error: "Trop de tentatives. Réessaie dans une minute." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "").slice(0, MAX_PASSWORD);
  const user = await db.user.findUnique({ where: { email } });
  // Même message et même temps de calcul que le compte existe ou non.
  if (!(await verifyPassword(password, user?.passwordHash)) || !user) return { error: "Email ou mot de passe incorrect." };
  await createSession(user.id);
  redirect("/app");
}

export async function logout() {
  await destroySession();
  redirect("/");
}

/** Enregistre ou remplace la clé API Claude du compte, après vérification auprès d'Anthropic. */
export async function saveKey(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  if (await tooManyAttempts()) return { error: "Trop de tentatives. Réessaie dans une minute." };
  const key = String(form.get("key") ?? "").trim();
  const error = await validateKey(key);
  if (error) return { error };
  await db.user.update({ where: { id: user.id }, data: { keyEncrypted: encrypt(key) } });
  revalidatePath("/app", "layout");
  return { ok: "Clé enregistrée." };
}

export async function removeKey() {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { keyEncrypted: null } });
  revalidatePath("/app", "layout");
}

export async function changePassword(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  if (await tooManyAttempts()) return { error: "Trop de tentatives. Réessaie dans une minute." };
  const next = String(form.get("next") ?? "");
  if (!(await verifyPassword(String(form.get("current") ?? "").slice(0, MAX_PASSWORD), user.passwordHash))) return { error: "Mot de passe actuel incorrect." };
  if (next.length < MIN_PASSWORD) return { error: `Le nouveau mot de passe doit faire au moins ${MIN_PASSWORD} caractères.` };
  if (next.length > MAX_PASSWORD) return { error: "Mot de passe trop long." };
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next) } });
  // Les autres appareils sont déconnectés : un mot de passe changé parce qu'il a fuité ne doit plus rien ouvrir.
  await db.session.deleteMany({ where: { userId: user.id } });
  await createSession(user.id);
  return { ok: "Mot de passe changé. Tes autres appareils sont déconnectés." };
}

export async function saveAccount(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const budget = Number(form.get("budget"));
  if (!Number.isFinite(budget) || budget < 0 || budget > 10_000) return { error: "Budget invalide." };
  const purge = String(form.get("purge") ?? "").trim();
  const purgeDays = purge === "" ? null : Number(purge);
  if (purgeDays !== null && (!Number.isInteger(purgeDays) || purgeDays < 1 || purgeDays > 3650))
    return { error: "Délai de suppression invalide : un nombre de jours entre 1 et 3650, ou vide pour ne jamais supprimer." };
  await db.user.update({ where: { id: user.id }, data: { monthlyBudgetUsd: budget, purgeDays } });
  revalidatePath("/app", "layout"); // sinon le formulaire se vide et réaffiche l'ancienne valeur
  return { ok: "Enregistré." };
}

function kindOf(host: string): string {
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return "youtube";
  if (/(^|\.)twitch\.tv$/.test(host)) return "twitch";
  if (/(^|\.)kick\.com$/.test(host)) return "kick";
  return "other";
}

export async function importUrl(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  let url: URL;
  try {
    url = new URL(String(form.get("url") ?? "").trim());
  } catch {
    return { error: "URL invalide." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: "URL invalide." };
  const blocked = await privateUrlError(url);
  if (blocked) return { error: blocked };
  const full = await storageError(user);
  if (full) return { error: full };

  const source = await db.source.create({
    data: { userId: user.id, kind: kindOf(url.hostname), url: url.href, title: url.href, status: "downloading", final: form.get("final") === "1" },
  });
  await db.job.create({
    data: { userId: user.id, sourceId: source.id, type: "ingest", payload: { sourceId: source.id } },
  });
  return { ok: "Import lancé." };
}

export async function deleteSource(id: string) {
  const user = await requireUser();
  const clips = await db.clip.findMany({ where: { sourceId: id, userId: user.id }, select: { id: true } });
  const { count } = await db.source.deleteMany({ where: { id, userId: user.id } }); // supprime aussi ses clips en base
  if (!count) return;
  await rm(abs(`${user.id}/sources/${id}`), { recursive: true, force: true });
  for (const clip of clips) await rm(abs(`${user.id}/clips/${clip.id}`), { recursive: true, force: true });
}

/** Réglages nettoyés, ou un message d'erreur si une musique ou une vidéo secondaire n'est pas à l'utilisateur. */
async function checkedEdit(userId: string, input: unknown): Promise<Edit | string> {
  const edit = sanitizeEdit(input);
  if (edit.music && !(await listMusic(userId)).includes(edit.music)) return "Musique introuvable.";
  if (edit.stackSourceId && !(await db.source.findFirst({ where: { id: edit.stackSourceId, userId, status: "ready" } })))
    return "Vidéo secondaire introuvable.";
  return edit;
}

async function newClip(input: { sourceId: string; title: string; start: number; end: number; edit: unknown }): Promise<{ error: string } | { id: string }> {
  const user = await requireUser();
  const source = await db.source.findFirst({ where: { id: String(input.sourceId), userId: user.id, status: "ready" } });
  if (!source) return { error: "Source introuvable ou pas encore prête." };

  const start = Number(input.start);
  const end = Number(input.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > (source.duration ?? 0) + 0.5)
    return { error: "Le début et la fin doivent être dans la vidéo." };
  if (end - start < 1) return { error: "Un clip dure au moins 1 seconde." };
  if (end - start > MAX_CLIP_SECONDS) return { error: `Un clip dure au maximum ${MAX_CLIP_SECONDS} secondes.` };
  const edit = await checkedEdit(user.id, { ...Object(input.edit), customWords: false });
  if (typeof edit === "string") return { error: edit };
  const full = await storageError(user);
  if (full) return { error: full };

  // Clip tiré d'un moment proposé (mêmes bornes à 2 s près) : il garde sa note.
  const moment = await db.candidate.findFirst({
    where: { userId: user.id, sourceId: source.id, start: { gte: start - 2, lte: start + 2 }, end: { gte: end - 2, lte: end + 2 } },
    orderBy: { score: "desc" },
  });
  const clip = await db.clip.create({
    data: {
      userId: user.id,
      sourceId: source.id,
      title: String(input.title).trim().slice(0, 150) || source.title.slice(0, 150),
      start,
      end,
      edit,
      score: moment?.score ?? null,
    },
  });
  await db.job.create({ data: { userId: user.id, clipId: clip.id, type: "render", payload: { clipId: clip.id } } });
  return { id: clip.id };
}

export async function createClip(input: { sourceId: string; title: string; start: number; end: number; edit: unknown }): Promise<FormState> {
  const result = await newClip(input);
  return "error" in result ? result : { ok: "Rendu lancé." };
}

/** Publier une vidéo déjà montée : un clip de toute la source, sans sous-titres ni retouche du son, puis la page de publication. */
export async function publishSource(sourceId: string): Promise<FormState> {
  const result = await fullClip(sourceId);
  if ("error" in result) return result;
  redirect(`/app/clips/${result.id}/publier`);
}

/** Vidéo importée déjà montée : crée son clip entier dès qu'elle est prête (appelé par la bibliothèque). */
export async function prepareFinal(sourceId: string): Promise<FormState> {
  const result = await fullClip(sourceId);
  return "error" in result ? result : {};
}

/** Le clip qui couvre toute une source, sans montage. Réutilise celui qui existe déjà. */
async function fullClip(sourceId: string): Promise<{ error: string } | { id: string }> {
  const user = await requireUser();
  const source = await db.source.findFirst({ where: { id: String(sourceId), userId: user.id, status: "ready" } });
  if (!source?.duration) return { error: "Source introuvable ou pas encore prête." };
  const existing = await db.clip.findFirst({
    where: { userId: user.id, sourceId: source.id, start: 0, end: { gte: source.duration - 0.05 }, status: { not: "error" } },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return { id: existing.id };
  if (source.duration > MAX_CLIP_SECONDS)
    return { error: `Cette vidéo dépasse ${MAX_CLIP_SECONDS / 60} minutes : elle ne peut pas être publiée telle quelle. Découpe-la en clips.` };
  return newClip({ sourceId: source.id, title: source.title, start: 0, end: source.duration, edit: { crop: "center", subtitles: false, loudnorm: false } });
}

/** Relance le rendu de clips existants, avec de nouveaux réglages et/ou des sous-titres corrigés. */
export async function rerenderClips(input: { ids: string[]; edit?: unknown; words?: unknown }): Promise<FormState> {
  const user = await requireUser();
  const ids = (Array.isArray(input.ids) ? input.ids : []).slice(0, 100).map(String);
  const edit = input.edit === undefined ? undefined : await checkedEdit(user.id, input.edit);
  if (typeof edit === "string") return { error: edit };

  // Un clip en cours de rendu n'est pas relancé : deux rendus écriraient dans le même dossier.
  const clips = await db.clip.findMany({ where: { id: { in: ids }, userId: user.id, status: { not: "rendering" }, source: { status: "ready" } } });
  for (const clip of clips) {
    const words = input.words === undefined ? undefined : sanitizeWords(input.words, clip.end - clip.start);
    if (words === null) return { error: "Sous-titres invalides." };
    const previous = sanitizeEdit(clip.edit);
    // Les mots déjà corrigés et le cadrage propre au clip survivent à l'application d'un template.
    const next: Edit = edit
      ? { ...edit, customWords: previous.customWords, keyframes: previous.keyframes, facecam: previous.facecam }
      : previous;
    if (words) next.customWords = true;
    await db.clip.update({
      where: { id: clip.id },
      data: { edit: next, status: "rendering", error: null, ...(words ? { words } : {}) },
    });
    await db.job.create({ data: { userId: user.id, clipId: clip.id, type: "render", payload: { clipId: clip.id } } });
  }
  return clips.length ? { ok: clips.length > 1 ? `${clips.length} rendus relancés.` : "Rendu relancé." } : { error: "Aucun clip à relancer." };
}

export async function getClipWords(id: string): Promise<Word[]> {
  const user = await requireUser();
  const clip = await db.clip.findFirst({ where: { id, userId: user.id }, select: { words: true, start: true, end: true } });
  return clip ? (sanitizeWords(clip.words, clip.end - clip.start) ?? []) : [];
}

export async function saveTemplate(name: string, edit: unknown): Promise<FormState> {
  const user = await requireUser();
  const clean = String(name).trim().slice(0, 60);
  if (!clean) return { error: "Donne un nom au template." };
  if ((await db.template.count({ where: { userId: user.id } })) >= 50) return { error: "50 templates au maximum." };
  // Un template ne transporte pas ce qui est propre à un clip.
  const data = { ...sanitizeEdit(edit), customWords: false, keyframes: [] };
  await db.template.create({ data: { userId: user.id, name: clean, edit: data } });
  return { ok: "Template enregistré." };
}

export async function deleteTemplate(id: string) {
  const user = await requireUser();
  await db.template.deleteMany({ where: { id, userId: user.id } });
}

export async function deleteClip(id: string) {
  const user = await requireUser();
  const { count } = await db.clip.deleteMany({ where: { id, userId: user.id } });
  if (count) await rm(abs(`${user.id}/clips/${id}`), { recursive: true, force: true });
}

/** Arrête tous les rendus en cours (d'une source, ou de tout le compte). Le worker voit son job disparaître et s'arrête.
 * Un clip jamais publié est supprimé ; un clip qui a des publications est gardé, en erreur « Rendu annulé ». */
export async function cancelRenders(sourceId?: string) {
  const user = await requireUser();
  const where = { userId: user.id, status: "rendering", ...(sourceId ? { sourceId: String(sourceId) } : {}) };
  const clips = await db.clip.findMany({ where, select: { id: true, _count: { select: { publications: true } } } });
  const drop = clips.filter((c) => c._count.publications === 0).map((c) => c.id);
  const keep = clips.filter((c) => c._count.publications > 0).map((c) => c.id);
  await db.job.deleteMany({ where: { userId: user.id, type: "render", clipId: { in: keep } } });
  await db.clip.updateMany({ where: { id: { in: keep }, userId: user.id }, data: { status: "error", error: "Rendu annulé." } });
  await db.clip.deleteMany({ where: { id: { in: drop }, userId: user.id } });
  await Promise.all(drop.map((id) => rm(abs(`${user.id}/clips/${id}`), { recursive: true, force: true })));
  return clips.length;
}

export async function deleteMusic(name: string) {
  const user = await requireUser();
  // Seulement un nom présent dans sa bibliothèque : jamais de chemin fourni par le navigateur.
  if ((await listMusic(user.id)).includes(name)) await rm(abs(`${user.id}/music/${name}`), { force: true });
}

/** Lance la détection des meilleurs moments. Avec Claude : vérifie d'abord que le coût estimé tient dans le budget du mois. */
export async function analyzeSource(sourceId: string, claude: boolean): Promise<FormState> {
  const user = await requireUser();
  const source = await db.source.findFirst({ where: { id: String(sourceId), userId: user.id, status: "ready" } });
  if (!source) return { error: "Source introuvable ou pas encore prête." };
  if (await db.job.findFirst({ where: { userId: user.id, sourceId: source.id, type: "analyze", status: { in: ["queued", "running"] } } }))
    return { error: "Une analyse est déjà en cours pour cette vidéo." };
  if (claude && !usesSubscription(user)) {
    if (!user.keyEncrypted) return { error: NO_KEY };
    const estimate = estimateAnalysisUsd(source.duration ?? 0);
    const left = user.monthlyBudgetUsd - (await monthSpentUsd(user.id));
    if (estimate > left)
      return { error: `Coût estimé ${estimate.toFixed(2)} $, budget restant ${Math.max(left, 0).toFixed(2)} $. Augmente ton budget dans Compte.` };
  }
  await db.job.create({
    data: { userId: user.id, sourceId: source.id, type: "analyze", payload: { sourceId: source.id, claude: Boolean(claude) } },
  });
  return { ok: "Analyse lancée." };
}

export async function deleteCandidate(id: string) {
  const user = await requireUser();
  await db.candidate.deleteMany({ where: { id, userId: user.id } });
}

/** Titres, descriptions, hashtags et score proposés par Claude pour un clip rendu. Compté dans Usage. */
export async function generateMeta(clipId: string, language: string): Promise<FormState & { meta?: ClipMeta }> {
  const user = await requireUser();
  const clip = await db.clip.findFirst({ where: { id: String(clipId), userId: user.id, status: "rendered" } });
  if (!clip) return { error: "Clip introuvable ou pas encore rendu." };
  const subscription = usesSubscription(user);
  if (!subscription && !user.keyEncrypted) return { error: NO_KEY };
  if (!subscription && (await monthSpentUsd(user.id)) >= user.monthlyBudgetUsd) return { error: "Budget Claude du mois atteint. Augmente-le dans Compte." };

  const words = sanitizeWords(clip.words, clip.end - clip.start) ?? [];
  const result = await generateClipMeta(
    subscription ? null : decrypt(user.keyEncrypted!),
    { title: clip.title, seconds: clip.end - clip.start, transcript: words.map((w) => w.w).join(" ") },
    String(language).slice(0, 30) || "français",
  );
  if (result.model)
    await db.usage.create({
      data: {
        userId: user.id,
        model: result.model,
        inputTokens: result.inputTokens ?? 0,
        outputTokens: result.outputTokens ?? 0,
        costUsd: subscription ? 0 : costUsd(result.model, result.inputTokens ?? 0, result.outputTokens ?? 0),
      },
    });
  if ("error" in result) return { error: result.error };
  await db.clip.update({ where: { id: clip.id }, data: { meta: result.meta, score: result.meta.viralScore } });
  return { ok: "Textes proposés par Claude.", meta: result.meta };
}

/** Planifie la publication d'un clip sur un ou plusieurs comptes. Une date passée publie tout de suite. */
export async function schedulePublications(input: {
  clipId: string;
  accountIds: string[];
  when: string;
  texts: { tiktok: string; instagram: string; youtubeTitle: string; youtubeDescription: string; x?: string };
  tiktokSound: string;
  madeForKids?: boolean;
  youtubePrivacy?: string;
  tiktok?: unknown; // réglages TikTok de la page de publication ; absents (calendrier) : envoi en brouillon
}): Promise<FormState> {
  const user = await requireUser();
  const clip = await db.clip.findFirst({ where: { id: String(input.clipId), userId: user.id, status: "rendered" } });
  if (!clip) return { error: "Clip introuvable ou pas encore rendu." };
  const ids = (Array.isArray(input.accountIds) ? input.accountIds : []).slice(0, 20).map(String);
  const accounts = await db.account.findMany({ where: { id: { in: ids }, userId: user.id } });
  if (accounts.length === 0) return { error: "Choisis au moins un compte." };

  const asked = new Date(input.when);
  if (Number.isNaN(asked.getTime())) return { error: "Date invalide." };
  if (asked.getTime() > Date.now() + 366 * 24 * 3600 * 1000) return { error: "La date est trop lointaine (un an au plus)." };
  const scheduledAt = asked.getTime() < Date.now() ? new Date() : asked;
  const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const sound = text(input.tiktokSound, 100);
  // Publication directe TikTok : seulement avec les réglages choisis à la main par l'utilisateur.
  const tiktok = input.tiktok === undefined || sound ? null : cleanTikTokSettings(input.tiktok);
  if (typeof tiktok === "string" && accounts.some((a) => a.provider === "tiktok")) return { error: tiktok };

  for (const account of accounts) {
    if (!isProvider(account.provider)) continue;
    // TikTok : seul le plafond des brouillons est connu, donc seuls les brouillons sont comptés.
    if (account.provider !== "tiktok" || sound) {
      const sameDay = await db.publication.count({
        where: {
          accountId: account.id,
          status: { not: "failed" },
          scheduledAt: { gt: new Date(scheduledAt.getTime() - 24 * 3600 * 1000), lt: new Date(scheduledAt.getTime() + 24 * 3600 * 1000) },
          ...(account.provider === "tiktok" ? { tiktokSound: { not: "" } } : {}),
        },
      });
      if (sameDay >= DAILY_LIMITS[account.provider])
        return { error: `${PROVIDERS[account.provider]} (${account.name}) : plafond de ${DAILY_LIMITS[account.provider]} par 24 heures atteint autour de cette date.` };
    }
  }

  for (const account of accounts) {
    const publication = await db.publication.create({
      data: {
        userId: user.id,
        clipId: clip.id,
        accountId: account.id,
        scheduledAt,
        title: account.provider === "youtube" ? text(input.texts?.youtubeTitle, 100) || clip.title.slice(0, 100) : "",
        description:
          account.provider === "youtube"
            ? text(input.texts?.youtubeDescription, 4000)
            : account.provider === "x"
              ? text(input.texts?.x, 280)
              : text(account.provider === "tiktok" ? input.texts?.tiktok : input.texts?.instagram, 2200),
        tiktokSound: account.provider === "tiktok" ? sound : "",
        ...(account.provider === "tiktok" && tiktok && typeof tiktok !== "string" ? { tiktok } : {}),
        madeForKids: account.provider === "youtube" && input.madeForKids === true,
        youtubePrivacy: account.provider === "youtube" && ["unlisted", "private"].includes(String(input.youtubePrivacy)) ? String(input.youtubePrivacy) : "public",
      },
    });
    // Le job attend dans la file jusqu'à `runAt` : c'est lui, la planification.
    await db.job.create({ data: { userId: user.id, clipId: clip.id, type: "publish", payload: { publicationId: publication.id }, runAt: scheduledAt } });
  }
  const later = accounts.some((a) => a.provider === "tiktok") ? " Sur TikTok, la vidéo peut mettre quelques minutes à apparaître sur le profil après sa publication." : "";
  return { ok: (accounts.length > 1 ? `${accounts.length} publications planifiées.` : "Publication planifiée.") + later };
}

export async function cancelPublication(id: string) {
  const user = await requireUser();
  // En attente : le worker ne trouve plus la ligne et abandonne le job. Déjà publiée : seule la ligne de Hooklip
  // disparaît, le post reste en ligne sur le réseau. Une publication en cours d'envoi ne se supprime pas.
  await db.publication.deleteMany({ where: { id, userId: user.id, status: { not: "publishing" } } });
}

/** Programme une série de clips, un créneau chacun, sur les mêmes comptes. Titre = nom du clip, `text` ajouté dessous. */
export async function scheduleSeries(input: { items: { clipId: string; when: string }[]; accountIds: string[]; text: string }): Promise<FormState> {
  const user = await requireUser();
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, 100);
  if (items.length === 0) return { error: "Choisis au moins une vidéo." };
  const clips = await db.clip.findMany({ where: { userId: user.id, id: { in: items.map((i) => String(i.clipId)) } }, select: { id: true, title: true } });
  const extra = String(input.text ?? "").trim().slice(0, 1500);
  let done = 0;
  for (const item of items) {
    const clip = clips.find((c) => c.id === String(item.clipId));
    if (!clip) continue;
    const body = [clip.title, extra].filter(Boolean).join("\n\n");
    const r = await schedulePublications({
      clipId: clip.id,
      accountIds: input.accountIds,
      when: String(item.when),
      texts: { tiktok: body, instagram: body, youtubeTitle: clip.title, youtubeDescription: extra, x: body.slice(0, 280) },
      tiktokSound: "",
    });
    // Un refus (plafond du réseau, clip pas rendu) arrête la série : les vidéos déjà programmées restent.
    if (r.error) return { error: `${done} vidéo(s) programmée(s), puis arrêt sur « ${clip.title} » : ${r.error}` };
    done++;
  }
  return { ok: `${done} vidéo${done > 1 ? "s" : ""} programmée${done > 1 ? "s" : ""}. Tout est dans le Calendrier.` };
}

/** Modifie une publication encore en attente : date et textes. Le job de la file est décalé à la nouvelle date. */
export async function updatePublication(input: { id: string; when: string; title: string; description: string }): Promise<FormState> {
  const user = await requireUser();
  const id = String(input.id);
  const publication = await db.publication.findFirst({ where: { id, userId: user.id }, include: { account: { select: { provider: true } } } });
  if (!publication) return { error: "Publication introuvable." };

  const asked = new Date(input.when);
  if (Number.isNaN(asked.getTime())) return { error: "Date invalide." };
  if (asked.getTime() > Date.now() + 366 * 24 * 3600 * 1000) return { error: "La date est trop lointaine (un an au plus)." };
  const scheduledAt = asked.getTime() < Date.now() ? new Date() : asked;
  const youtube = publication.account.provider === "youtube";
  const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

  // shortcut: le plafond par 24 heures n'est pas revérifié à la nouvelle date ; à ajouter si des comptes s'en approchent.
  // Le filtre sur le statut évite de toucher une publication que le worker vient de prendre.
  const { count } = await db.publication.updateMany({
    where: { id, userId: user.id, status: "scheduled" },
    data: {
      scheduledAt,
      title: youtube ? text(input.title, 100) || publication.title : "",
      description: text(input.description, youtube ? 4000 : publication.account.provider === "x" ? 280 : 2200),
    },
  });
  if (!count) return { error: "Cette publication n'est plus en attente : elle ne peut plus être modifiée." };
  await db.job.updateMany({
    where: { userId: user.id, type: "publish", status: "queued", payload: { path: ["publicationId"], equals: id } },
    data: { runAt: scheduledAt },
  });
  return { ok: "Publication modifiée." };
}

export async function retryPublication(id: string): Promise<FormState> {
  const user = await requireUser();
  const { count } = await db.publication.updateMany({ where: { id, userId: user.id, status: "failed" }, data: { status: "scheduled", error: null, scheduledAt: new Date() } });
  if (!count) return { error: "Publication introuvable." };
  const publication = await db.publication.findUniqueOrThrow({ where: { id } });
  await db.job.create({ data: { userId: user.id, clipId: publication.clipId, type: "publish", payload: { publicationId: id } } });
  return { ok: "Nouvelle tentative lancée." };
}

/** Déconnecte un compte. Ses publications (passées et à venir) disparaissent avec lui. */
export async function deleteAccount(id: string) {
  const user = await requireUser();
  await db.account.deleteMany({ where: { id, userId: user.id } });
}

/** Crée d'un coup un clip par moment proposé, avec les mêmes réglages. */
/** Découpe toute la source en parties de même durée, avec les réglages de l'éditeur (sous-titres, accroche, vidéo empilée…). */
export async function splitSource(input: { sourceId: string; seconds: number; numbered: boolean; edit: unknown }): Promise<FormState> {
  const user = await requireUser();
  const source = await db.source.findFirst({ where: { id: String(input.sourceId), userId: user.id, status: "ready" } });
  if (!source?.duration) return { error: "Source introuvable ou pas encore prête." };
  const seconds = Number(input.seconds);
  if (!Number.isFinite(seconds) || seconds < MIN_PART_SECONDS || seconds > MAX_CLIP_SECONDS)
    return { error: `Une partie dure entre ${MIN_PART_SECONDS} et ${MAX_CLIP_SECONDS} secondes.` };
  const parts = splitParts(source.duration, seconds, MAX_CLIP_SECONDS);
  if (parts.length > MAX_PARTS) return { error: `Cela ferait ${parts.length} parties (${MAX_PARTS} au plus). Choisis une durée plus longue.` };
  // Images clés du cadrage manuel : propres à un extrait, elles n'ont pas de sens sur toutes les parties.
  const edit = await checkedEdit(user.id, { ...Object(input.edit), customWords: false, keyframes: [] });
  if (typeof edit === "string") return { error: edit };
  const full = await storageError(user);
  if (full) return { error: full };

  const numbered = input.numbered !== false && parts.length > 1;
  for (const [i, part] of parts.entries()) {
    const label = `Partie ${i + 1}`;
    const hook = numbered ? [edit.hook.trim(), label].filter(Boolean).join(" · ").slice(0, 120) : edit.hook;
    const clip = await db.clip.create({
      data: {
        userId: user.id,
        sourceId: source.id,
        title: (parts.length > 1 ? `${source.title.slice(0, 120)} – ${label.toLowerCase()}/${parts.length}` : source.title).slice(0, 150),
        start: part.start,
        end: part.end,
        edit: { ...edit, hook },
      },
    });
    await db.job.create({ data: { userId: user.id, clipId: clip.id, type: "render", payload: { clipId: clip.id } } });
  }
  return { ok: `${parts.length} partie${parts.length > 1 ? "s" : ""} en cours de rendu, l'une après l'autre. Elles arrivent dans Vidéos finales.` };
}

export async function createClipsBatch(input: { sourceId: string; candidateIds: string[]; edit: unknown }): Promise<FormState> {
  const user = await requireUser();
  const source = await db.source.findFirst({ where: { id: String(input.sourceId), userId: user.id, status: "ready" } });
  if (!source) return { error: "Source introuvable ou pas encore prête." };
  const ids = (Array.isArray(input.candidateIds) ? input.candidateIds : []).slice(0, 20).map(String);
  const candidates = await db.candidate.findMany({ where: { id: { in: ids }, userId: user.id, sourceId: source.id }, orderBy: { score: "desc" } });
  if (candidates.length === 0) return { error: "Aucun moment à transformer en clip." };
  const edit = await checkedEdit(user.id, { ...Object(input.edit), customWords: false, keyframes: [] });
  if (typeof edit === "string") return { error: edit };
  const full = await storageError(user);
  if (full) return { error: full };

  for (const c of candidates) {
    const clip = await db.clip.create({
      data: { userId: user.id, sourceId: source.id, title: c.title.slice(0, 150), start: c.start, end: Math.min(c.end, c.start + MAX_CLIP_SECONDS), edit, score: c.score },
    });
    await db.job.create({ data: { userId: user.id, clipId: clip.id, type: "render", payload: { clipId: clip.id } } });
  }
  return { ok: `${candidates.length} rendus lancés. Ils passent l'un après l'autre.` };
}

/** Demande au worker de relire les vues et les « J'aime » des posts publiés. */
export async function refreshStats(): Promise<FormState> {
  const user = await requireUser();
  if (await db.job.findFirst({ where: { userId: user.id, type: "stats", status: { in: ["queued", "running"] } } })) return { ok: "Relevé déjà en cours." };
  await db.job.create({ data: { userId: user.id, type: "stats", payload: {} } });
  return { ok: "Relevé lancé." };
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Envoie un lien de réinitialisation. La réponse est la même que le compte existe ou non. */
export async function requestReset(_: FormState, form: FormData): Promise<FormState> {
  if (await tooManyAttempts()) return { error: "Trop de tentatives. Réessaie dans une minute." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const user = await db.user.findUnique({ where: { email } });
  if (user) {
    const token = randomBytes(32).toString("hex");
    await db.passwordReset.deleteMany({ where: { userId: user.id } }); // un seul lien valable à la fois
    await db.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600 * 1000) } });
    const link = `${APP_URL}/reinitialiser/${token}`;
    const sent = await sendMail(
      email,
      "Hooklip : choisir un nouveau mot de passe",
      `Bonjour,\n\nPour choisir un nouveau mot de passe, ouvre ce lien (valable une heure, utilisable une fois) :\n\n${link}\n\nSi tu n'as rien demandé, ignore ce message : ton mot de passe ne change pas.\n`,
      emailHtml({
        preheader: "Ton lien pour choisir un nouveau mot de passe, valable une heure.",
        title: "Choisis un nouveau mot de passe",
        paragraphs: ["Tu as demandé à changer le mot de passe de ton compte Hooklip. Le bouton ci-dessous est valable une heure, et une seule fois."],
        button: { label: "Choisir mon mot de passe", url: link },
        footer: "Tu n'as rien demandé ? Ignore ce message : ton mot de passe ne change pas.",
      }),
    ).catch((e) => {
      console.error(e);
      return false;
    });
    // Sans serveur d'email, l'administrateur retrouve le lien dans le journal du serveur.
    if (!sent) console.log(`[Hooklip] Lien de réinitialisation pour ${email} : ${link}`);
  }
  return {
    ok: mailConfigured()
      ? "Si un compte existe avec cet email, un lien vient d'être envoyé. Il est valable une heure."
      : "Si un compte existe avec cet email, un lien a été créé. L'envoi d'emails n'est pas configuré sur ce serveur : demande le lien à l'administrateur.",
  };
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  if (await tooManyAttempts()) return { error: "Trop de tentatives. Réessaie dans une minute." };
  const password = String(form.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { error: `Le mot de passe doit faire au moins ${MIN_PASSWORD} caractères.` };
  if (password.length > MAX_PASSWORD) return { error: "Mot de passe trop long." };
  if (password !== String(form.get("confirm") ?? "")) return { error: "Les deux mots de passe ne sont pas identiques." };
  const reset = await db.passwordReset.findUnique({ where: { tokenHash: sha256(String(form.get("token") ?? "")) } });
  if (!reset || reset.expiresAt < new Date()) return { error: "Ce lien a expiré ou a déjà servi. Refais une demande." };

  await db.user.update({ where: { id: reset.userId }, data: { passwordHash: await hashPassword(password) } });
  await db.passwordReset.deleteMany({ where: { userId: reset.userId } });
  await db.session.deleteMany({ where: { userId: reset.userId } }); // quiconque était connecté avec l'ancien mot de passe est déconnecté
  await createSession(reset.userId);
  redirect("/app");
}

// --- Clips recommandés : niches Twitch / Kick relevées par le worker ---

export async function findCategories(platform: string, query: string): Promise<{ error: string } | { categories: Category[] }> {
  await requireUser();
  if (!isNichePlatform(platform)) return { error: "Plateforme inconnue." };
  if (platform === "twitch" && !twitchConfigured()) return { error: "Twitch n'est pas encore configuré sur Hooklip." };
  const q = String(query).trim().slice(0, 80);
  if (q.length < 2) return { categories: [] };
  try {
    return { categories: await searchCategories(platform, q) };
  } catch {
    return { error: `${NICHE_PLATFORMS[platform]} ne répond pas pour le moment. Réessaie.` };
  }
}

function nicheSettings(input: { language?: unknown; period?: unknown; everyHours?: unknown }) {
  return {
    language: typeof input.language === "string" && input.language in LANGUAGES ? input.language : "",
    period: input.period === "week" ? "week" : "day",
    everyHours: EVERY_HOURS.includes(Number(input.everyHours)) ? Number(input.everyHours) : 6,
  };
}

export async function addNiche(input: { platform: string; categoryId: string; name: string; language?: string; period?: string; everyHours?: number }): Promise<FormState> {
  const user = await requireUser();
  if (!isNichePlatform(input.platform)) return { error: "Plateforme inconnue." };
  const categoryId = String(input.categoryId).slice(0, 100);
  const name = String(input.name).trim().slice(0, 100);
  if (!categoryId || !name) return { error: "Choisis une catégorie." };
  if ((await db.niche.count({ where: { userId: user.id } })) >= MAX_NICHES) return { error: `${MAX_NICHES} niches au plus.` };
  const settings = nicheSettings(input);
  // Kick ne donne pas la langue des clips.
  if (input.platform === "kick") settings.language = "";
  await db.niche.upsert({
    where: { userId_platform_categoryId: { userId: user.id, platform: input.platform, categoryId } },
    create: { userId: user.id, platform: input.platform, categoryId, name, ...settings },
    update: { ...settings, fetchedAt: null },
  });
  revalidatePath("/app/recommandes");
  return { ok: `${name} ajoutée. Les premiers clips arrivent d'ici une minute.` };
}

export async function updateNiche(input: { id: string; language?: string; period?: string; everyHours?: number }) {
  const user = await requireUser();
  const niche = await db.niche.findFirst({ where: { id: String(input.id), userId: user.id } });
  if (!niche) return;
  const settings = nicheSettings(input);
  if (niche.platform === "kick") settings.language = "";
  // Langue ou période changée : les clips déjà relevés ne correspondent plus.
  const changed = settings.language !== niche.language || settings.period !== niche.period;
  if (changed) await db.recommendation.deleteMany({ where: { nicheId: niche.id, status: { not: "imported" } } });
  await db.niche.update({ where: { id: niche.id }, data: { ...settings, ...(changed ? { fetchedAt: null } : {}) } });
  revalidatePath("/app/recommandes");
}

export async function refreshNiches() {
  const user = await requireUser();
  await db.niche.updateMany({ where: { userId: user.id }, data: { fetchedAt: null } });
  revalidatePath("/app/recommandes");
}

export async function deleteNiche(id: string) {
  const user = await requireUser();
  await db.niche.deleteMany({ where: { id: String(id), userId: user.id } }); // supprime ses clips recommandés ; les sources déjà importées restent
  revalidatePath("/app/recommandes");
}

/** Importe un clip recommandé comme source à découper : il est horizontal, il faut le recadrer. */
export async function importRecommendation(id: string): Promise<FormState> {
  const user = await requireUser();
  const reco = await db.recommendation.findFirst({ where: { id: String(id), userId: user.id } });
  if (!reco) return { error: "Clip introuvable." };
  const full = await storageError(user);
  if (full) return { error: full };
  const source = await db.source.create({
    data: { userId: user.id, kind: reco.platform, url: reco.url, title: reco.title || reco.url, status: "downloading" },
  });
  await db.job.create({ data: { userId: user.id, sourceId: source.id, type: "ingest", payload: { sourceId: source.id } } });
  await db.recommendation.update({ where: { id: reco.id }, data: { status: "imported" } });
  revalidatePath("/app/recommandes");
  return { ok: "Import lancé : le clip arrive dans tes sources." };
}

export async function dismissRecommendation(id: string) {
  const user = await requireUser();
  await db.recommendation.updateMany({ where: { id: String(id), userId: user.id }, data: { status: "dismissed" } });
  revalidatePath("/app/recommandes");
}

// --- Fast clip : une vidéo déjà à la bonne durée, deux ou trois réglages, puis la programmation ---

/** Source d'un fast clip à partir d'un lien ou d'un clip recommandé. Renvoie l'id de la source créée. */
export async function fastSource(input: { url?: string; recoId?: string }): Promise<{ error: string } | { id: string }> {
  const user = await requireUser();
  let url: URL;
  let title: string;
  let kind: string;
  const reco = input.recoId ? await db.recommendation.findFirst({ where: { id: String(input.recoId), userId: user.id } }) : null;
  try {
    url = new URL(reco ? reco.url : String(input.url ?? "").trim());
  } catch {
    return { error: input.recoId ? "Clip introuvable." : "URL invalide." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: "URL invalide." };
  const blocked = await privateUrlError(url);
  if (blocked) return { error: blocked };
  if (reco) {
    title = reco.title || url.href;
    kind = reco.platform;
  } else {
    title = url.href;
    kind = kindOf(url.hostname);
  }
  const full = await storageError(user);
  if (full) return { error: full };
  const source = await db.source.create({ data: { userId: user.id, kind, url: url.href, title, status: "downloading" } });
  await db.job.create({ data: { userId: user.id, sourceId: source.id, type: "ingest", payload: { sourceId: source.id } } });
  if (reco) await db.recommendation.update({ where: { id: reco.id }, data: { status: "imported" } });
  return { id: source.id };
}

/** Rend toute la source avec les réglages rapides, puis ouvre la page de publication (qui attend la fin du rendu). */
export async function fastClip(input: { sourceId: string; title: string; edit: unknown }): Promise<FormState> {
  const user = await requireUser();
  const source = await db.source.findFirst({ where: { id: String(input.sourceId), userId: user.id, status: "ready" } });
  if (!source?.duration) return { error: "Vidéo pas encore prête." };
  if (source.duration > MAX_CLIP_SECONDS)
    return { error: `Cette vidéo dure plus de ${MAX_CLIP_SECONDS / 60} minutes : découpe-la dans l'éditeur.` };
  const title = String(input.title ?? "").trim().slice(0, 150) || source.title;
  const result = await newClip({ sourceId: source.id, title, start: 0, end: source.duration, edit: input.edit });
  if ("error" in result) return result;
  redirect(`/app/clips/${result.id}/publier`);
}

// --- Cookies YouTube du serveur (propriétaire seulement) ---

export async function saveYoutubeCookies(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isOwner(user)) return { error: "Réservé au propriétaire." };
  const file = form.get("cookies");
  if (!(file instanceof File) || file.size === 0) return { error: "Choisis le fichier cookies.txt." };
  if (file.size > 1024 * 1024) return { error: "Fichier trop gros pour un fichier de cookies." };
  const text = await file.text();
  if (!/^# (Netscape )?HTTP Cookie File/.test(text.trimStart()) || !text.includes(".youtube.com"))
    return { error: "Ce n'est pas un export de cookies YouTube au format Netscape (cookies.txt)." };
  const target = abs(YOUTUBE_COOKIES);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text, { mode: 0o600 });
  revalidatePath("/app/compte");
  return { ok: "Cookies enregistrés : les prochains imports YouTube les utilisent." };
}

export async function deleteYoutubeCookies() {
  const user = await requireUser();
  if (!isOwner(user)) return;
  await rm(abs(YOUTUBE_COOKIES), { force: true });
  revalidatePath("/app/compte");
}

// --- Accroches, préréglage de marque, pilote automatique, résumé hebdo ---

/** Quatre accroches proposées par Claude pour un passage de la source, d'après le transcript de l'analyse. Compté dans Usage. */
export async function suggestHooks(input: { sourceId: string; start: number; end: number; title: string }): Promise<FormState & { hooks?: string[] }> {
  const user = await requireUser();
  const analysis = await db.analysis.findFirst({ where: { sourceId: String(input.sourceId), userId: user.id }, select: { transcript: true } });
  const lines = Array.isArray(analysis?.transcript) ? (analysis.transcript as [number, string][]) : [];
  const start = Number(input.start) || 0;
  const end = Number(input.end) || 0;
  const transcript = lines
    .filter(([t]) => t >= start - 5 && t <= end)
    .map(([, text]) => text)
    .join(" ")
    .slice(0, 6000);
  const title = String(input.title ?? "").slice(0, 150);
  if (!transcript && !title) return { error: "Donne un titre au clip ou lance l'analyse de la vidéo : Claude a besoin de savoir de quoi parle le passage." };
  const subscription = usesSubscription(user);
  if (!subscription && !user.keyEncrypted) return { error: NO_KEY };
  if (!subscription && (await monthSpentUsd(user.id)) >= user.monthlyBudgetUsd) return { error: "Budget Claude du mois atteint. Augmente-le dans Compte." };

  const result = await generateHooks(subscription ? null : decrypt(user.keyEncrypted!), { title, transcript }, "la langue du transcript (français par défaut)");
  if (result.model)
    await db.usage.create({
      data: {
        userId: user.id,
        model: result.model,
        inputTokens: result.inputTokens ?? 0,
        outputTokens: result.outputTokens ?? 0,
        costUsd: subscription ? 0 : costUsd(result.model, result.inputTokens ?? 0, result.outputTokens ?? 0),
      },
    });
  if ("error" in result) return { error: result.error };
  return { hooks: result.hooks };
}

/** Template appliqué d'office aux nouveaux clips. "" = aucun. */
export async function setBrandTemplate(id: string): Promise<FormState> {
  const user = await requireUser();
  const template = id ? await db.template.findFirst({ where: { id: String(id), userId: user.id } }) : null;
  if (id && !template) return { error: "Template introuvable." };
  await db.user.update({ where: { id: user.id }, data: { brandTemplateId: template?.id ?? null } });
  return { ok: template ? `« ${template.name} » s'applique désormais à chaque nouveau clip.` : "Plus de préréglage de marque." };
}

const MAX_PILOTS = 10;

/** Règle du pilote automatique (voir autopilot() dans worker/worker.py). */
export async function saveAutopilot(input: {
  id?: string;
  name: string;
  on: boolean;
  accountIds: string[];
  clipIds: string[] | null; // null : toutes les vidéos non réservées
  rule: unknown;
  text: string;
}): Promise<FormState & { id?: string }> {
  const user = await requireUser();
  const existing = input.id ? await db.autopilot.findFirst({ where: { id: String(input.id), userId: user.id }, select: { id: true } }) : null;
  if (input.id && !existing) return { error: "Pilote introuvable." };
  if (!existing && (await db.autopilot.count({ where: { userId: user.id } })) >= MAX_PILOTS) return { error: `${MAX_PILOTS} pilotes au maximum.` };
  const ids = (Array.isArray(input.accountIds) ? input.accountIds : []).slice(0, 20).map(String);
  const accounts = await db.account.findMany({ where: { id: { in: ids }, userId: user.id }, select: { id: true } });
  if (input.on && accounts.length === 0) return { error: "Choisis au moins un compte." };
  const picked = Array.isArray(input.clipIds) ? input.clipIds.slice(0, 500).map(String) : [];
  const clips = picked.length ? await db.clip.findMany({ where: { id: { in: picked }, userId: user.id }, select: { id: true } }) : [];
  if (Array.isArray(input.clipIds) && clips.length === 0) return { error: "Choisis au moins une vidéo, ou laisse le pilote prendre toutes les vidéos." };
  const r = (input.rule ?? {}) as Record<string, unknown>;
  let rule;
  if (r.mode === "interval") {
    const hours = Math.min(24, Math.max(1, Math.round(Number(r.hours) || 0)));
    const from = Math.min(23, Math.max(0, Math.round(Number(r.from) || 0)));
    const to = Math.min(23, Math.max(from, Math.round(Number(r.to) || 0)));
    rule = { mode: "interval", hours, from, to };
  } else {
    const times = (Array.isArray(r.times) ? r.times : []).map(String).filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).slice(0, 12);
    if (input.on && times.length === 0) return { error: "Ajoute au moins une heure de sortie." };
    rule = { mode: "daily", times: [...new Set(times)].sort() };
  }
  const data = {
    name: String(input.name ?? "").trim().slice(0, 60),
    on: Boolean(input.on),
    accountIds: accounts.map((a) => a.id),
    clipIds: clips.map((c) => c.id),
    rule,
    text: String(input.text ?? "").trim().slice(0, 500),
  };
  const pilot = existing
    ? await db.autopilot.update({ where: { id: existing.id }, data, select: { id: true } })
    : await db.autopilot.create({ data: { userId: user.id, ...data }, select: { id: true } });
  revalidatePath("/app/calendrier");
  revalidatePath("/app/pilote");
  return { id: pilot.id, ok: data.on ? "Pilote activé : il remplit les 48 prochaines heures, toutes les 10 minutes." : "Pilote en pause." };
}

export async function deleteAutopilot(id: string): Promise<FormState> {
  const user = await requireUser();
  await db.autopilot.deleteMany({ where: { id: String(id), userId: user.id } });
  revalidatePath("/app/calendrier");
  revalidatePath("/app/pilote");
  return { ok: "Pilote supprimé." };
}

export async function setWeeklyDigest(on: boolean) {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { weeklyDigest: Boolean(on) } });
  revalidatePath("/app/compte");
}

// --- Chaînes suivies ---

/** Suit une chaîne YouTube ou un compte Twitch : ses nouvelles vidéos sont importées, analysées et découpées par le worker. */
export async function addWatch(input: { url: string; clips: number }): Promise<FormState> {
  const user = await requireUser();
  const page = channelPage(String(input.url ?? ""));
  if (!page) return { error: "Colle l'adresse d'une chaîne YouTube (youtube.com/@pseudo) ou d'un compte Twitch (twitch.tv/pseudo)." };
  if ((await db.watch.count({ where: { userId: user.id } })) >= MAX_WATCHES) return { error: `${MAX_WATCHES} chaînes au maximum.` };
  if (await db.watch.findFirst({ where: { userId: user.id, url: page.url } })) return { error: "Cette chaîne est déjà suivie." };
  // Montage des clips : le préréglage de marque du moment, sinon les réglages par défaut.
  const brand = user.brandTemplateId ? await db.template.findFirst({ where: { id: user.brandTemplateId, userId: user.id } }) : null;
  const edit = await checkedEdit(user.id, { ...Object(brand?.edit ?? DEFAULT_EDIT), customWords: false, keyframes: [] });
  await db.watch.create({
    data: { userId: user.id, ...page, clips: Math.min(10, Math.max(1, Math.round(Number(input.clips) || 3))), edit: typeof edit === "string" ? DEFAULT_EDIT : edit },
  });
  revalidatePath("/app/sources");
  return { ok: "Chaîne suivie. Les vidéos déjà en ligne sont ignorées : seules les prochaines seront importées." };
}

export async function deleteWatch(id: string) {
  const user = await requireUser();
  await db.watch.deleteMany({ where: { id: String(id), userId: user.id } });
  revalidatePath("/app/sources");
}

// --- Validation par un client ---


/** Lien à envoyer à un client : il approuve ou refuse les clips choisis, sans compte. Le jeton n'est montré qu'une fois. */
export async function createReviewLink(input: { name: string; clipIds: string[] }): Promise<FormState & { url?: string }> {
  const user = await requireUser();
  const ids = (Array.isArray(input.clipIds) ? input.clipIds : []).slice(0, 50).map(String);
  const clips = await db.clip.findMany({ where: { id: { in: ids }, userId: user.id, status: "rendered" }, select: { id: true } });
  if (clips.length === 0) return { error: "Choisis au moins une vidéo prête." };
  const token = randomBytes(24).toString("base64url");
  await db.reviewLink.create({ data: { userId: user.id, tokenHash: sha256(token), name: String(input.name ?? "").trim().slice(0, 80) || "Client", clipIds: clips.map((c) => c.id) } });
  // Le pilote automatique attend l'avis du client avant de publier ces clips.
  await db.clip.updateMany({ where: { id: { in: clips.map((c) => c.id) } }, data: { review: "pending", reviewNote: null } });
  return { ok: `Lien prêt pour ${clips.length} vidéo${clips.length > 1 ? "s" : ""}, valable ${REVIEW_DAYS} jours.`, url: `${APP_URL}/avis/${token}` };
}

/** Réponse du client (page publique /avis/[jeton]) : approuvé ou refusé, avec un commentaire facultatif. */
export async function answerReview(input: { token: string; clipId: string; approved: boolean; note: string }): Promise<FormState> {
  const link = await findReviewLink(input.token);
  if (!link || !link.clipIds.includes(String(input.clipId))) return { error: "Lien expiré ou vidéo introuvable." };
  await db.clip.updateMany({
    where: { id: String(input.clipId), userId: link.userId },
    data: { review: input.approved ? "approved" : "rejected", reviewNote: String(input.note ?? "").trim().slice(0, 500) || null },
  });
  return { ok: input.approved ? "Merci, vidéo approuvée." : "Merci, vidéo refusée." };
}

// --- Notifications push et validation sur mobile ---

/** Enregistre l'abonnement push d'un navigateur (téléphone ou ordinateur). Le worker y envoie les alertes. */
export async function savePushSub(input: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<FormState> {
  const user = await requireUser();
  const endpoint = String(input?.endpoint ?? "");
  const p256dh = String(input?.keys?.p256dh ?? "");
  const auth = String(input?.keys?.auth ?? "");
  if (!isPushEndpoint(endpoint) || endpoint.length > 1000 || !/^[\w-]{20,200}$/.test(p256dh) || !/^[\w-]{10,100}$/.test(auth))
    return { error: "Abonnement invalide." };
  const data = { userId: user.id, p256dh, auth };
  await db.pushSub.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });
  return { ok: "Notifications activées sur cet appareil." };
}

export async function deletePushSub(endpoint: string) {
  const user = await requireUser();
  await db.pushSub.deleteMany({ where: { endpoint: String(endpoint), userId: user.id } });
}

/** Valider un moment proposé (écran Valider) : il devient un clip avec le préréglage de marque, puis disparaît de la liste. */
export async function acceptCandidate(id: string): Promise<FormState> {
  const user = await requireUser();
  const candidate = await db.candidate.findFirst({ where: { id: String(id), userId: user.id } });
  if (!candidate) return { error: "Moment introuvable." };
  const brand = user.brandTemplateId ? await db.template.findFirst({ where: { id: user.brandTemplateId, userId: user.id } }) : null;
  const result = await newClip({
    sourceId: candidate.sourceId,
    title: candidate.title,
    start: candidate.start,
    end: Math.min(candidate.end, candidate.start + MAX_CLIP_SECONDS),
    edit: { ...Object(brand?.edit ?? DEFAULT_EDIT), keyframes: [] },
  });
  if ("error" in result) return result;
  await db.candidate.deleteMany({ where: { id: candidate.id } });
  return { ok: "Clip en préparation." };
}

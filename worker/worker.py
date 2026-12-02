"""Worker Hooklip : prend les jobs dans la table "Job" de Postgres et les exécute un par un."""

import base64
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.parse
import urllib.request
import uuid
import wave
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import psycopg
import yt_dlp
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

import publish as networks
from crypto import decrypt, encrypt
from emails import render_email
from detect import (BUCKET, bucket_mean, build_candidates, clean_moments, cli_answer, combine, cost_usd, format_slice,
                    normalize, slices, spread)
from render import (build_ass, build_srt, drop_spans, emoji_moments, group_lines, is_filler, keep_intervals, loud_peaks, out_size,
                    remap_time, remap_words, render_cmd, smooth, speech_segments, spread_translation, thumb_cmd, voice_cmd)

DATA = Path(os.environ.get("DATA_DIR", "/data"))
MAX_HOURS = float(os.environ.get("MAX_SOURCE_HOURS", "8"))
# Espace minimum à laisser libre sur le serveur, tous comptes confondus (même réglage dans web/lib/storage.ts).
MIN_FREE_BYTES = float(os.environ.get("MIN_FREE_GB") or 20) * 1024**3
MAX_ATTEMPTS = 3
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "small")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL") or "claude-opus-5-5"

# Prisma stocke les dates en UTC sans fuseau.
NOW = "(now() at time zone 'utc')"

# Un seul job lourd à la fois par utilisateur ; SKIP LOCKED permet de lancer plusieurs workers.
CLAIM = f"""
UPDATE "Job" SET status = 'running', attempts = attempts + 1, "updatedAt" = {NOW}
WHERE id = (
  SELECT j.id FROM "Job" j
  WHERE j.status = 'queued' AND j."runAt" <= {NOW}
    AND NOT EXISTS (SELECT 1 FROM "Job" r WHERE r."userId" = j."userId" AND r.status = 'running')
  ORDER BY j."createdAt"
  FOR UPDATE SKIP LOCKED LIMIT 1
)
RETURNING *
"""


class Fatal(Exception):
    """Erreur définitive : inutile de réessayer. Le message est affiché à l'utilisateur."""


class Cancelled(Exception):
    """Le job a disparu de la base (clip supprimé ou rendu annulé depuis le site) : on arrête tout."""


def proxy_cmd(src: Path, dst: Path) -> list[str]:
    """Aperçu 480p léger pour la prévisualisation dans le navigateur."""
    return [
        "ffmpeg", "-y", "-i", str(src),
        "-vf", "scale=-2:480",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "28",
        "-c:a", "aac", "-b:a", "96k",
        "-movflags", "+faststart",
        "-progress", "pipe:1", "-nostats", "-loglevel", "error",
        str(dst),
    ]


def probe_duration(file: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(file)],
        capture_output=True, text=True,
    )
    try:
        return float(out.stdout.strip())
    except ValueError:
        raise Fatal("Fichier vidéo illisible.")


def check_disk():
    if shutil.disk_usage(DATA).free < MIN_FREE_BYTES:
        raise Fatal("Le serveur est presque plein : réessaie plus tard.")


def free_quota(conn, user_id: str, source_id: str = "") -> int:
    """Octets encore disponibles dans le quota de l'utilisateur (sources et clips, sans compter `source_id`)."""
    row = conn.execute(
        'SELECT u."storageQuotaGb" * 1024.0 ^ 3 '
        '- COALESCE((SELECT SUM("sizeBytes") FROM "Source" WHERE "userId" = u.id AND id <> %s), 0) '
        '- COALESCE((SELECT SUM("sizeBytes") FROM "Clip" WHERE "userId" = u.id), 0) AS free FROM "User" u WHERE u.id = %s',
        [source_id, user_id],
    ).fetchone()
    return int(row["free"]) if row else 0


# Cookies d'un compte YouTube, déposés par le propriétaire depuis la page Compte (web/app/actions.ts).
# Sans eux, YouTube bloque souvent les serveurs (« not a bot ») et toujours les vidéos à restriction d'âge.
YOUTUBE_COOKIES = DATA / "_admin" / "youtube-cookies.txt"


def download_error(message: str, has_cookies: bool) -> Exception:
    """Message clair pour les refus connus de YouTube ; les autres erreurs restent réessayables."""
    fix = ("Les cookies YouTube enregistrés ne sont plus valides : renouvelle-les dans Compte." if has_cookies
           else "Il faut connecter un compte YouTube au serveur (cookies, page Compte du propriétaire).")
    if "confirm your age" in message:
        return Fatal(f"Vidéo réservée aux adultes : YouTube exige un compte connecté. {fix}")
    if "not a bot" in message or "Sign in to confirm" in message:
        return Fatal(f"YouTube bloque le téléchargement depuis le serveur. {fix}")
    if "Private video" in message or "Video unavailable" in message:
        return Fatal("Vidéo privée ou indisponible : vérifie le lien.")
    return RuntimeError(f"Téléchargement impossible. Vérifie le lien. Détail : {message}")


def private_host(url: str) -> bool:
    """URL qui vise le réseau interne (base, site, métadonnées du serveur) : jamais téléchargée. Même règle que web/lib/net.ts."""
    import ipaddress
    import socket

    host = urllib.parse.urlsplit(url).hostname or ""
    try:
        addresses = {info[4][0] for info in socket.getaddrinfo(host, None)}
    except (socket.gaierror, UnicodeError):
        return False  # introuvable : yt-dlp donnera l'erreur
    for a in addresses:
        ip = ipaddress.ip_address(a.split("%")[0])
        ip = ip.ipv4_mapped or ip if ip.version == 6 else ip
        if not ip.is_global:
            return True
    return False


def source_music(info: dict) -> str | None:
    """Musique que la plateforme a reconnue dans la vidéo (YouTube : « Musique de cette vidéo »), « Artiste – Titre »."""
    track, artist = (info.get("track") or "").strip(), (info.get("artist") or ", ".join(info.get("artists") or [])).strip()
    if not track:
        return None
    return (f"{artist} – {track}" if artist else track)[:200]


def check_duration(seconds: float):
    if seconds > MAX_HOURS * 3600:
        raise Fatal(f"Vidéo trop longue : {seconds / 3600:.1f} h (maximum {MAX_HOURS:g} h).")


def make_progress(conn, job):
    """Renvoie une fonction qui écrit la progression du job, seulement quand le pourcentage change."""
    last = -1

    def progress(percent: float):
        nonlocal last
        percent = max(0, min(99, int(percent)))
        if percent != last:
            last = percent
            cur = conn.execute('UPDATE "Job" SET progress = %s, "updatedAt" = ' + NOW + " WHERE id = %s", [percent, job["id"]])
            if cur.rowcount == 0:
                raise Cancelled()

    return progress


def run_ffmpeg(cmd: list[str], duration: float, progress, lo: float, hi: float, cwd: Path | None = None):
    """Lance FFmpeg et fait avancer la progression de `lo` à `hi`."""
    process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=cwd)
    try:
        for line in process.stdout:
            if line.startswith("out_time_us=") and duration > 0:
                try:
                    progress(lo + int(line.split("=")[1]) / 1e6 / duration * (hi - lo))
                except ValueError:
                    pass  # "N/A" en début d'encodage
    except Cancelled:
        process.kill()
        process.wait()
        raise
    if process.wait() != 0:
        raise Fatal("FFmpeg n'a pas pu traiter cette vidéo : " + process.stderr.read()[-300:])


def ingest(conn, job):
    """Télécharge la source si c'est une URL, puis mesure sa durée et crée l'aperçu."""
    src = conn.execute('SELECT * FROM "Source" WHERE id = %s', [job["payload"]["sourceId"]]).fetchone()
    if src is None:  # supprimée entre-temps
        return
    check_disk()
    folder = DATA / src["userId"] / "sources" / src["id"]
    folder.mkdir(parents=True, exist_ok=True)

    progress = make_progress(conn, job)

    if src["url"] and private_host(src["url"]):
        raise Fatal("Cette adresse pointe vers un réseau privé : impossible de l'importer.")
    if src["url"]:
        def hook(d):
            total = d.get("total_bytes") or d.get("total_bytes_estimate")
            if d["status"] == "downloading" and total:
                # shortcut: vidéo et audio téléchargés séparément font repartir la barre de zéro.
                progress(d.get("downloaded_bytes", 0) / total * 70)

        options = {
            "outtmpl": str(folder / "source.%(ext)s"),
            # 1440p quand il existe : un cadre vertical pris dans du 16:9 garde plus de détails une fois agrandi en 1080x1920.
            "format": "bv*[height<=1440]+ba/b[height<=1440]/b",
            "merge_output_format": "mp4",
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "progress_hooks": [hook],
            # shortcut: yt-dlp ne respecte la limite que si le site annonce la taille ; la vérification après coup reste.
            "max_filesize": max(1, free_quota(conn, src["userId"], src["id"])),
        }
        # yt-dlp réécrit le fichier de cookies : il travaille sur une copie.
        cookies = None
        if YOUTUBE_COOKIES.is_file():
            cookies = folder / "cookies.txt"
            shutil.copyfile(YOUTUBE_COOKIES, cookies)
            options["cookiefile"] = str(cookies)
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                info = ydl.extract_info(src["url"], download=False)
                check_duration(info.get("duration") or 0)
                conn.execute('UPDATE "Source" SET title = %s, music = %s WHERE id = %s',
                             [(info.get("title") or src["url"])[:200], source_music(info), src["id"]])
                ydl.download([src["url"]])
        except yt_dlp.utils.DownloadError as e:
            raise download_error(str(e), cookies is not None)
        finally:
            if cookies:
                cookies.unlink(missing_ok=True)
        file = next((p for p in folder.glob("source.*") if p.suffix != ".part"), None)
        if file is None:  # yt-dlp a refusé le fichier, trop lourd pour le quota restant
            raise Fatal("Vidéo trop lourde pour l'espace qu'il te reste. Supprime des sources ou des clips, puis réessaie.")
        conn.execute('UPDATE "Source" SET status = %s WHERE id = %s', ["analyzing", src["id"]])
    else:
        file = DATA / src["filePath"]

    duration = probe_duration(file)
    check_duration(duration)

    proxy = folder / "proxy.mp4"
    run_ffmpeg(proxy_cmd(file, proxy), duration, progress, 70, 100)

    size = file.stat().st_size + proxy.stat().st_size
    if size > free_quota(conn, src["userId"], src["id"]):
        raise Fatal("Quota de stockage dépassé. Supprime des sources ou des clips pour continuer.")

    updated = conn.execute(
        'UPDATE "Source" SET status = %s, duration = %s, "sizeBytes" = %s, "filePath" = %s, "proxyPath" = %s, error = NULL WHERE id = %s',
        ["ready", duration, size, file.relative_to(DATA).as_posix(), proxy.relative_to(DATA).as_posix(), src["id"]],
    )
    if updated.rowcount == 0:  # source supprimée pendant le traitement
        shutil.rmtree(folder, ignore_errors=True)
    elif job["payload"].get("watchId"):  # vidéo d'une chaîne suivie : analyse dans la foulée
        user = conn.execute('SELECT * FROM "User" WHERE id = %s', [src["userId"]]).fetchone()
        conn.execute('INSERT INTO "Job" (id, "userId", "sourceId", type, payload) VALUES (%s, %s, %s, %s, %s)',
                     [uuid.uuid4().hex, src["userId"], src["id"], "analyze",
                      Jsonb({"sourceId": src["id"], "claude": uses_subscription(user) or bool(user["keyEncrypted"]), "watchId": job["payload"]["watchId"]})])


_whisper = None


def read_wav(audio: Path):
    """Échantillons (entre -1 et 1) d'un WAV mono 16 kHz produit par FFmpeg."""
    import numpy as np

    with wave.open(str(audio)) as f:
        return np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768


def audio_levels(audio: Path, step: float) -> list[float]:
    """Volume (RMS) par tranche de `step` secondes."""
    import numpy as np

    samples = read_wav(audio)
    size = int(16000 * step)
    return [float(np.sqrt(np.mean(samples[i:i + size] ** 2))) for i in range(0, len(samples) - size + 1, size)]


def transcribe(audio: Path, on_progress) -> tuple[list[dict], str]:
    """Mots horodatés [{w, start, end}] et langue détectée, avec faster-whisper, en local."""
    global _whisper
    if _whisper is None:
        from faster_whisper import WhisperModel  # import lent : seulement au premier rendu

        _whisper = WhisperModel(WHISPER_MODEL, device="auto", compute_type="int8")
    # Lecture directe du WAV : évite le décodeur PyAV de faster-whisper.
    samples = read_wav(audio)
    segments, info = _whisper.transcribe(samples, word_timestamps=True, vad_filter=True)
    words = []
    for segment in segments:  # générateur : la transcription avance à chaque tour
        words += [{"w": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)} for w in segment.words or []]
        on_progress(segment.end / info.duration if info.duration else 1)
    return words, info.language


# shortcut: deux voix Piper seulement, le français sert de repli. Ajouter ici d'autres
# langues (liste : huggingface.co/rhasspy/piper-voices) quand le besoin arrive.
VOICES = {"fr": "fr_FR-siwis-medium", "en": "en_US-lessac-medium"}
_voices = {}


def speak(text: str, language: str, dst: Path) -> float:
    """Écrit `text` dit par une voix de synthèse Piper (locale) dans un WAV. Renvoie sa durée."""
    name = VOICES.get(language, VOICES["fr"])
    if name not in _voices:
        from piper import PiperVoice

        folder = Path(os.environ.get("HF_HOME", "/models")) / "piper"
        folder.mkdir(parents=True, exist_ok=True)
        if not (folder / f"{name}.onnx.json").exists():  # téléchargée une fois, gardée dans le volume `models`
            subprocess.run([sys.executable, "-m", "piper.download_voices", name, "--data-dir", str(folder)], check=True)
        _voices[name] = PiperVoice.load(str(folder / f"{name}.onnx"))
    with wave.open(str(dst), "wb") as f:
        _voices[name].synthesize_wav(text, f)
    with wave.open(str(dst)) as f:
        return f.getnframes() / f.getframerate()


def voice_track(words: list[dict], language: str, duration: float, folder: Path) -> str:
    """Redit la transcription avec la voix de synthèse, chaque phrase calée sur son instant d'origine."""
    segments = speech_segments(words)
    parts = []
    for i, (t, text) in enumerate(segments):
        length = speak(text, language, folder / f"tts{i}.wav")
        slot = (segments[i + 1][0] if i + 1 < len(segments) else duration) - t
        parts.append((f"tts{i}.wav", t, length / max(slot, 0.1)))
    done = subprocess.run(voice_cmd(parts, duration, "voice.wav"), cwd=folder, capture_output=True, text=True)
    for wav, _, _ in parts:
        (folder / wav).unlink(missing_ok=True)
    if done.returncode != 0:
        raise Fatal("Impossible d'assembler la voix de synthèse : " + done.stderr[-300:])
    return "voice.wav"


def separate_voice(source: Path, start: float, duration: float, dst: Path) -> bool:
    """Garde seulement la voix du passage (Demucs htdemucs) : musique et sons du jeu retirés. False si pas de son.

    Sur le processeur, compter environ deux minutes de calcul par minute de clip.
    """
    import numpy as np
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", str(source),
         "-vn", "-f", "f32le", "-ac", "2", "-ar", "44100", "-"],
        capture_output=True,
    ).stdout
    if len(raw) < 44100 * 8:  # moins de 0,1 s de son : pas de piste audio
        return False
    torch.hub.set_dir(str(Path(os.environ.get("HF_HOME", "/models")) / "torch"))  # poids gardés entre deux rendus
    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
    model = get_model("htdemucs")
    model.eval()
    wav = torch.from_numpy(np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).T.copy())
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    with torch.no_grad():
        stems = apply_model(model, ((wav - mean) / std)[None], device="cpu", progress=False)[0]
    vocals = stems[model.sources.index("vocals")] * std + mean
    pcm = (vocals.clamp(-1, 1).T.numpy() * 32767).astype(np.int16)
    with wave.open(str(dst), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(44100)
        f.writeframes(pcm.tobytes())
    return True


YUNET = Path(os.environ.get("YUNET_MODEL", "/opt/models/yunet.onnx"))


def scene_cuts(video: Path, start: float, duration: float) -> list[float]:
    """Changements de plan dans le clip (PySceneDetect), en secondes depuis son début."""
    from scenedetect import ContentDetector, detect

    scenes = detect(str(video), ContentDetector(), start_time=start, end_time=start + duration)
    return [round(s.get_seconds() - start, 2) for s, _ in scenes[1:]]


def track_face(video: Path, start: float, duration: float, on_progress, cuts: list[float] = (), two: bool = False) -> list:
    """Centre horizontal du plus grand visage (0 à 1) : une mesure par seconde, plus une juste après chaque changement de plan.

    two : mode duo, renvoie (centre de gauche, centre de droite) des deux plus grands visages, ou None s'il y en a moins de deux.
    """
    import cv2

    # YuNet (OpenCV) : trouve aussi les petits visages et ceux de trois quarts, comme une facecam dans un coin.
    # Haar en secours, si le modèle n'est pas installé (tests hors Docker).
    yunet = cv2.FaceDetectorYN.create(str(YUNET), "", (320, 320), 0.6) if YUNET.is_file() else None
    haar = None if yunet else cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    capture = cv2.VideoCapture(str(video))
    times = sorted({*(float(t) for t in range(int(duration) + 1)), *(c + 0.1 for c in cuts if c + 0.1 < duration)})
    points = []
    for t in times:
        capture.set(cv2.CAP_PROP_POS_MSEC, (start + t) * 1000)
        ok, frame = capture.read()
        center = None
        if ok:
            width = frame.shape[1]
            if yunet:
                yunet.setInputSize((width, frame.shape[0]))
                _, faces = yunet.detect(frame)
                faces = [] if faces is None else [f[:4] for f in faces]
            else:
                faces = haar.detectMultiScale(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), 1.1, 5, minSize=(40, 40))
            if two and len(faces) >= 2:
                biggest = sorted(faces, key=lambda f: -f[2] * f[3])[:2]
                center = tuple(sorted(float(f[0] + f[2] / 2) / width for f in biggest))
            elif len(faces) and not two:
                x, _, w, _ = max(faces, key=lambda f: f[2] * f[3])
                center = float(x + w / 2) / width
        points.append((t, center))
        on_progress(t / max(duration, 1))
    capture.release()
    return points


EMOJI_DIR = Path(os.environ.get("EMOJI_DIR", "/opt/emoji"))


def pick_cover(video: Path, duration: float) -> float:
    """Instant de la couverture : l'image la plus nette avec un visage bien visible, parmi 8 prises entre 10 % et 90 % du clip."""
    fallback = round(duration / 3, 2)
    try:
        import cv2

        yunet = cv2.FaceDetectorYN.create(str(YUNET), "", (320, 320), 0.6) if YUNET.is_file() else None
        capture = cv2.VideoCapture(str(video))
        best, best_t = -1.0, fallback
        for i in range(8):
            t = duration * (0.1 + 0.8 * i / 7)
            capture.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
            ok, frame = capture.read()
            if not ok:
                continue
            small = cv2.resize(frame, (360, max(1, round(360 * frame.shape[0] / frame.shape[1]))))
            sharp = cv2.Laplacian(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()
            face = 0.0
            if yunet:
                yunet.setInputSize((small.shape[1], small.shape[0]))
                _, faces = yunet.detect(small)
                if faces is not None and len(faces):
                    face = max(float(f[2] * f[3]) for f in faces) / (small.shape[0] * small.shape[1])
            score = min(sharp / 300, 1) + 2 * min(face / 0.05, 1)  # un visage compte plus que la netteté
            if score > best:
                best, best_t = score, round(t, 2)
        capture.release()
        return best_t
    except Exception:  # la couverture est un plus : jamais une raison d'échouer
        traceback.print_exc()
        return fallback


LANGUAGE_NAMES = {"en": "anglais", "es": "espagnol", "de": "allemand", "it": "italien", "pt": "portugais", "fr": "français"}
TRANSLATE_SCHEMA = {
    "type": "object", "properties": {"lines": {"type": "array", "items": {"type": "string"}}},
    "required": ["lines"], "additionalProperties": False,
}


def ask_claude(conn, user: dict, system: str, prompt: str, schema: dict) -> dict:
    """Un appel à Claude pendant un rendu : abonnement du propriétaire ou clé de l'utilisateur (budget vérifié). Compté dans Usage."""
    import anthropic

    if uses_subscription(user):
        data, tokens_in, tokens_out = claude_cli(system, prompt, schema)
        conn.execute('INSERT INTO "Usage" (id, "userId", model, "inputTokens", "outputTokens", "costUsd") VALUES (%s, %s, %s, %s, %s, 0)',
                     [uuid.uuid4().hex, user["id"], CLAUDE_MODEL, tokens_in, tokens_out])
        if data is None:
            raise Fatal("Claude n'a pas pu répondre. Relance le rendu.")
        return data
    if not user["keyEncrypted"]:
        raise Fatal("Aucune clé API Claude sur ce compte. Ajoute-la dans Compte, puis relance le rendu.")
    spent = conn.execute(
        f'SELECT COALESCE(SUM("costUsd"), 0) AS total FROM "Usage" WHERE "userId" = %s AND "createdAt" >= date_trunc(\'month\', {NOW})', [user["id"]],
    ).fetchone()["total"]
    if spent >= user["monthlyBudgetUsd"]:
        raise Fatal("Budget Claude mensuel atteint. Augmente-le dans Compte, puis relance le rendu.")
    client = anthropic.Anthropic(api_key=decrypt(user["keyEncrypted"], os.environ["MASTER_KEY"]))
    try:
        response = client.beta.messages.create(
            model=CLAUDE_MODEL, max_tokens=8000, betas=["server-side-fallback-2026-07-01"], fallbacks="default",
            system=system, messages=[{"role": "user", "content": prompt}],
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
        )
    except anthropic.AuthenticationError:
        raise Fatal("Clé Claude refusée par Anthropic. Remplace-la dans Compte.")
    except (anthropic.PermissionDeniedError, anthropic.BadRequestError) as e:
        raise Fatal(f"Requête refusée par Anthropic : {e.message}")
    except (anthropic.RateLimitError, anthropic.APIConnectionError, anthropic.APIStatusError) as e:
        raise RuntimeError(f"Anthropic est injoignable ou limite le débit ({type(e).__name__}). Nouvelle tentative plus tard.")
    usage = response.usage
    tokens_in = usage.input_tokens + (usage.cache_creation_input_tokens or 0) + (usage.cache_read_input_tokens or 0)
    conn.execute('INSERT INTO "Usage" (id, "userId", model, "inputTokens", "outputTokens", "costUsd") VALUES (%s, %s, %s, %s, %s, %s)',
                 [uuid.uuid4().hex, user["id"], response.model, tokens_in, usage.output_tokens, cost_usd(response.model, tokens_in, usage.output_tokens)])
    text = next((b.text for b in response.content if b.type == "text"), "")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        raise RuntimeError("Réponse de Claude illisible. Nouvelle tentative plus tard.")


def translate_texts(conn, user: dict, words: list[dict], hook: str, outro: str, target: str) -> tuple[list[dict], str, str]:
    """Sous-titres, accroche et message de fin traduits par Claude. Chaque phrase garde le temps de la phrase d'origine."""
    segments = group_lines(words, max_chars=70)
    texts = [" ".join(w["w"] for w in seg) for seg in segments] + [hook, outro]
    system = (f"Tu traduis les sous-titres d'une vidéo courte en {LANGUAGE_NAMES[target]}. Garde le ton oral, l'argot et l'énergie, "
              "pas une traduction littérale. Une ligne traduite par ligne reçue, dans le même ordre, même nombre de lignes. "
              "Une ligne vide reste vide.")
    lines = ask_claude(conn, user, system, json.dumps(texts, ensure_ascii=False), TRANSLATE_SCHEMA).get("lines") or []
    if len(lines) != len(texts):
        raise RuntimeError("Traduction incomplète. Nouvelle tentative plus tard.")
    return spread_translation(segments, lines[:-2]), lines[-2], lines[-1]


def render(conn, job):
    """Produit un clip (vertical par défaut) à partir des réglages de Clip.edit (voir web/lib/edit.ts)."""
    check_disk()
    clip = conn.execute(
        'SELECT c.*, s."filePath", s."proxyPath" FROM "Clip" c JOIN "Source" s ON s.id = c."sourceId" WHERE c.id = %s',
        [job["payload"]["clipId"]],
    ).fetchone()
    if clip is None:  # supprimé entre-temps
        return
    progress = make_progress(conn, job)
    source = DATA / clip["filePath"]
    start, duration = clip["start"], clip["end"] - clip["start"]
    folder = DATA / clip["userId"] / "clips" / clip["id"]
    folder.mkdir(parents=True, exist_ok=True)
    edit = clip["edit"]

    # Voix isolée : sert au son du clip et à la transcription (plus juste sans la musique du jeu).
    voice_only = None
    if edit.get("voiceOnly"):
        progress(2)
        if separate_voice(source, start, duration, folder / "voice_only.wav"):
            voice_only = folder / "voice_only.wav"
        progress(20)
    base = 20 if voice_only else 0

    # Mots : ceux corrigés par l'utilisateur, sinon une transcription si un réglage en a besoin.
    custom = bool(edit.get("customWords")) and clip["words"] is not None
    words, language, zooms = (clip["words"], clip["language"] or "fr", []) if custom else ([], "fr", [])
    need_words = not custom and (edit.get("subtitles") or edit.get("voice") or edit.get("cutSilences") or edit.get("emojis"))
    if need_words or edit.get("zoomPunch"):
        audio = folder / "audio.wav"
        cut = ["-i", str(voice_only)] if voice_only else ["-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", str(source)]
        extracted = subprocess.run(
            ["ffmpeg", "-y", *cut, "-vn", "-ac", "1", "-ar", "16000", "-loglevel", "error", str(audio)],
            capture_output=True,
        )
        if extracted.returncode == 0:  # sinon : pas de piste audio
            if need_words:
                words, language = transcribe(audio, lambda f: progress(base + f * (40 - base)))
            if edit.get("zoomPunch"):
                zooms = loud_peaks(audio_levels(audio, 0.25), 0.25, max(1, int(duration // 10)))
        audio.unlink(missing_ok=True)
    progress(40)

    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate", "-of", "csv=p=0", str(source)],
        capture_output=True, text=True,
    ).stdout.strip().split(",")
    try:
        w, h = int(probe[0]), int(probe[1])
        num, den = probe[2].split("/")
        fps = probe[2] if 1 <= int(num) / int(den) <= 60 else "30"  # cadence aberrante (flux variable) : 30
    except (ValueError, IndexError, ZeroDivisionError):
        raise Fatal("Cette source n'a pas de piste vidéo.")

    points, points2 = [(0.0, 0.5)], None
    if edit.get("crop") == "duo":
        proxy = DATA / clip["proxyPath"]
        try:
            cuts = scene_cuts(proxy, start, duration)
        except Exception:
            traceback.print_exc()
            cuts = []
        pairs = track_face(proxy, start, duration, lambda f: progress(40 + f * 15), cuts, two=True)
        # Jamais deux visages à la fois : chaque moitié garde un côté de l'image.
        points = smooth([(t, c[0] if c else None) for t, c in pairs], cuts=cuts) if any(c for _, c in pairs) else [(0.0, 0.25)]
        points2 = smooth([(t, c[1] if c else None) for t, c in pairs], cuts=cuts) if any(c for _, c in pairs) else [(0.0, 0.75)]
    elif edit.get("crop") == "face":
        proxy = DATA / clip["proxyPath"]
        try:
            cuts = scene_cuts(proxy, start, duration)
        except Exception:  # le suivi marche aussi sans : le cadre glisse au lieu de sauter
            traceback.print_exc()
            cuts = []
        points = smooth(track_face(proxy, start, duration, lambda f: progress(40 + f * 15), cuts), cuts=cuts)
    elif edit.get("crop") == "manual" and edit.get("keyframes"):
        points = sorted((k["t"], k["x"]) for k in edit["keyframes"])
    progress(55)

    # Sans parole détectée, rien à couper et rien à dire : le son d'origine reste.
    # Coupe des silences : les hésitations (« euh », « hum ») partent aussi, du son comme des sous-titres.
    spoken = words
    keep = None
    if edit.get("cutSilences") and words:
        spoken = [w for w in words if not is_filler(w)] or words
        keep = drop_spans(keep_intervals(spoken, duration), [(w["start"], w["end"]) for w in words if is_filler(w)]) or None
    out_duration = sum(b - a for a, b in keep) if keep else duration
    timed = remap_words(spoken, keep) if keep else spoken
    hook, watermark, outro = edit.get("hook") or "", edit.get("watermark") or "", edit.get("outro") or ""

    # Emojis sur les mots forts, avec un zoom au même instant si les zooms sont activés.
    emojis = []
    if edit.get("emojis") and spoken:
        moments = [(a, b, EMOJI_DIR / f"{code}.png") for a, b, code in emoji_moments(spoken, max(1, int(duration // 6)))]
        moments = [m for m in moments if m[2].is_file()]
        if edit.get("zoomPunch"):
            zooms = sorted({*zooms, *(a for a, _, _ in moments)})
        emojis = [(round(remap_time(a, keep), 3) if keep else a, round(remap_time(b, keep), 3) if keep else b, str(png)) for a, b, png in moments]

    target, voice_language = edit.get("translate") or "", language
    if target in LANGUAGE_NAMES and target != language and timed:
        user = conn.execute('SELECT * FROM "User" WHERE id = %s', [clip["userId"]]).fetchone()
        timed, hook, outro = translate_texts(conn, user, timed, hook, outro, target)
        voice_language = target  # la voix de synthèse lit la traduction

    subtitles = bool(words) and bool(edit.get("subtitles"))
    has_ass = subtitles or bool(hook.strip()) or bool(watermark.strip()) or bool(outro.strip())
    if has_ass:
        (folder / "subs.ass").write_text(
            build_ass(timed if subtitles else [], edit.get("subStyle"), hook, watermark, out_duration,
                      hook_full=bool(edit.get("hookFull")), hook_style=edit.get("hookStyle"), size=out_size(edit), outro=outro), encoding="utf-8")
    if subtitles:
        (folder / "clip.srt").write_text(build_srt(timed), encoding="utf-8")

    voice = voice_track(timed, voice_language, out_duration, folder) if edit.get("voice") and words else None
    music = DATA / clip["userId"] / "music" / Path(edit.get("music") or "-").name
    stack, stack_start = None, 0.0
    if edit.get("stackSourceId") and edit.get("crop") not in ("split", "duo"):
        row = conn.execute('SELECT "filePath", duration FROM "Source" WHERE id = %s AND "userId" = %s AND status = %s',
                           [edit["stackSourceId"], clip["userId"], "ready"]).fetchone()
        if row is None:
            raise Fatal("La vidéo secondaire n'existe plus. Choisis-en une autre.")
        stack = str(DATA / row["filePath"])
        # Parties d'une même vidéo : chacune reprend la vidéo secondaire là où le temps de la source l'amène.
        stack_start = clip["start"] % row["duration"] if row["duration"] else 0
    has_audio = bool(subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(source)],
        capture_output=True, text=True,
    ).stdout.strip())

    output = folder / "clip.mp4"
    cmd = render_cmd(source, output, start, duration, (w, h), fps, edit, points,
                     ass="subs.ass" if has_ass else None, keep=keep, zooms=zooms, voice=voice,
                     music=str(music) if music.is_file() else None, stack=stack, stack_start=stack_start,
                     source_audio=has_audio, audio=voice_only.name if voice_only else None, points2=points2, emojis=emojis)
    # cwd = dossier du clip : le filtre `ass` reçoit un simple nom de fichier, sans caractères à échapper.
    run_ffmpeg(cmd, out_duration, progress, 55, 100, cwd=folder)
    (folder / "voice.wav").unlink(missing_ok=True)
    (folder / "voice_only.wav").unlink(missing_ok=True)
    cover_at = pick_cover(output, out_duration)
    subprocess.run(thumb_cmd("clip.mp4", "thumb.jpg", cover_at), cwd=folder, capture_output=True)

    updated = conn.execute(
        'UPDATE "Clip" SET status = %s, words = %s, language = %s, "outputPath" = %s, "srtPath" = %s, "sizeBytes" = %s, "coverAt" = %s, error = NULL WHERE id = %s',
        ["rendered", Jsonb(words), language, output.relative_to(DATA).as_posix(),
         (folder / "clip.srt").relative_to(DATA).as_posix() if subtitles else None, output.stat().st_size, cover_at, clip["id"]],
    )
    if updated.rowcount == 0:  # clip supprimé pendant le rendu
        shutil.rmtree(folder, ignore_errors=True)


def audio_per_second(file: Path, duration: float, on_progress) -> list[float]:
    """Volume (RMS) de chaque seconde de la source, lu au fil de l'eau : rien n'est écrit sur le disque."""
    import numpy as np

    process = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-i", str(file), "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    out = []
    while chunk := process.stdout.read(16000):  # une seconde : 8000 échantillons de 2 octets
        samples = np.frombuffer(chunk[:len(chunk) // 2 * 2], np.int16).astype(np.float32) / 32768
        out.append(float(np.sqrt(np.mean(samples ** 2))) if len(samples) else 0.0)
        if len(out) % 60 == 0 and duration:
            on_progress(len(out) / duration)
    process.wait()
    return out


def youtube_heatmap(url: str) -> list[tuple[float, float, float]]:
    """Courbe « Most replayed » de YouTube : (début, fin, valeur). Vide si YouTube n'en fournit pas."""
    with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "noplaylist": True}) as ydl:
        info = ydl.extract_info(url, download=False)
    return [(h["start_time"], h["end_time"], h["value"]) for h in info.get("heatmap") or []]


def http_json(url: str, params: dict | None = None, headers: dict | None = None, post: bool = False) -> dict:
    query = urllib.parse.urlencode(params or {})
    target = url if post or not query else f"{url}?{query}"
    request = urllib.request.Request(target, data=query.encode() if post else None, headers=headers or {})
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


def twitch_configured() -> bool:
    return bool(os.environ.get("TWITCH_CLIENT_ID") and os.environ.get("TWITCH_CLIENT_SECRET"))


_twitch_token = {"value": "", "expires": 0.0}


def helix(path: str, params: dict) -> list[dict]:
    """Appel à l'API Twitch Helix avec un jeton d'application, gardé jusqu'à son expiration."""
    client_id = os.environ["TWITCH_CLIENT_ID"]
    if time.time() > _twitch_token["expires"]:
        token = http_json("https://id.twitch.tv/oauth2/token", {
            "client_id": client_id, "client_secret": os.environ["TWITCH_CLIENT_SECRET"], "grant_type": "client_credentials",
        }, post=True)
        _twitch_token.update(value=token["access_token"], expires=time.time() + token["expires_in"] - 300)
    return http_json(f"https://api.twitch.tv/helix/{path}", params, {"Client-Id": client_id, "Authorization": f"Bearer {_twitch_token['value']}"})["data"]


def twitch_clips(url: str) -> list[tuple[float, float, float]] | None:
    """Clips créés par les viewers sur une VOD Twitch, via l'API officielle Helix : (début, fin, poids).

    None si TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET ne sont pas configurés ou si l'URL n'est pas une VOD.
    """
    vod = re.search(r"/videos/(\d+)", url)
    if not twitch_configured() or not vod:
        return None
    videos = helix("videos", {"id": vod.group(1)})
    if not videos:
        return []
    created = datetime.fromisoformat(videos[0]["created_at"].replace("Z", "+00:00"))
    # Les clips sont filtrés par date de création : on prend la semaine qui suit le début du live.
    clips = helix("clips", {
        "broadcaster_id": videos[0]["user_id"], "first": 100,
        "started_at": created.strftime("%Y-%m-%dT%H:%M:%SZ"), "ended_at": (created + timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ"),
    })
    return [
        (c["vod_offset"], c["vod_offset"] + c["duration"], math.log1p(c["view_count"]))
        for c in clips if c.get("video_id") == vod.group(1) and c.get("vod_offset") is not None
    ]


def transcribe_source(file: Path, duration: float, folder: Path, on_progress) -> list[tuple[float, str]]:
    """Transcrit toute la source par morceaux de 10 minutes : [(instant, phrase)]. Mémoire constante, même sur 8 h."""
    lines, step, wav = [], 600, folder / "analyse.wav"
    for start in range(0, math.ceil(duration), step):
        extracted = subprocess.run(
            ["ffmpeg", "-y", "-ss", str(start), "-t", str(step), "-i", str(file), "-vn", "-ac", "1", "-ar", "16000", "-loglevel", "error", str(wav)],
            capture_output=True,
        )
        if extracted.returncode != 0:  # pas de piste audio
            break
        length = min(step, duration - start)
        words, _ = transcribe(wav, lambda f: on_progress((start + f * length) / duration))
        lines += [(round(start + t, 1), text) for t, text in speech_segments(words)]
    wav.unlink(missing_ok=True)
    return lines


MOMENTS_PROMPT = """Tu repères les meilleurs moments d'un live ou d'une vidéo pour en faire des clips courts (TikTok, Reels, Shorts).

Tu reçois une tranche du transcript. Chaque ligne commence par l'instant où elle est dite, en secondes depuis le début de la vidéo, entre crochets.

Propose au plus 5 moments qui tiendraient seuls devant quelqu'un qui n'a pas vu le reste : blague, clash, annonce, moment émotionnel, réaction forte, anecdote qui a une chute. Si rien ne s'y prête, renvoie une liste vide : mieux vaut aucun moment qu'un moment faible.

Pour chaque moment :
- start et end : en secondes, sur la même échelle que le transcript. Commence juste avant la mise en place et termine juste après la chute. Vise 20 à 90 secondes.
- title : un titre court et accrocheur, dans la langue du transcript.
- reason : une phrase qui dit pourquoi ce moment marche.
- category : blague, clash, annonce, emotion ou autre.
- score : de 0 à 100, ton estimation de son potentiel en clip. Indicatif, sois sévère."""

MOMENTS_SCHEMA = {
    "type": "object",
    "properties": {"moments": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "start": {"type": "integer"}, "end": {"type": "integer"}, "title": {"type": "string"}, "reason": {"type": "string"},
            "category": {"type": "string", "enum": ["blague", "clash", "annonce", "emotion", "autre"]}, "score": {"type": "integer"},
        },
        "required": ["start", "end", "title", "reason", "category", "score"], "additionalProperties": False,
    }}},
    "required": ["moments"], "additionalProperties": False,
}


def uses_subscription(user: dict) -> bool:
    """Mode abonnement : seulement le compte du propriétaire de l'instance, jamais ceux des autres utilisateurs."""
    owner = (os.environ.get("SUBSCRIPTION_EMAIL") or "").strip().lower()
    return bool(os.environ.get("CLAUDE_CODE_OAUTH_TOKEN")) and bool(owner) and user["email"] == owner


def claude_cli(system: str, prompt: str, schema: dict) -> tuple[dict | None, int, int]:
    """Un appel à Claude par Claude Code (`claude -p`), payé par l'abonnement du jeton CLAUDE_CODE_OAUTH_TOKEN."""
    # Une clé API dans l'environnement passerait avant le jeton d'abonnement.
    env = {k: v for k, v in os.environ.items() if k not in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")}
    try:
        done = subprocess.run(
            ["claude", "-p", "--output-format", "json", "--json-schema", json.dumps(schema), "--model", CLAUDE_MODEL,
             "--system-prompt", system, "--tools", "", "--no-session-persistence"],
            input=prompt, capture_output=True, text=True, encoding="utf-8", timeout=900, env=env, cwd=tempfile.gettempdir(),
        )
    except FileNotFoundError:
        raise Fatal("Claude Code n'est pas installé dans le worker : le mode abonnement ne peut pas tourner.")
    except subprocess.TimeoutExpired:
        raise RuntimeError("Claude Code n'a pas répondu en 15 minutes. Nouvelle tentative plus tard.")
    data, tokens_in, tokens_out, error = cli_answer(done.stdout)
    if error:
        raise Fatal(f"Claude Code (abonnement) a refusé : {error}")
    return data, tokens_in, tokens_out


def claude_moments(conn, user: dict, transcript: list[tuple[float, str]], duration: float, on_progress, notes: list[str]) -> list[dict]:
    """Fait lire le transcript à Claude, tranche par tranche, avec la clé de l'utilisateur ou l'abonnement du propriétaire. Chaque appel est noté dans Usage."""
    import anthropic

    subscription = uses_subscription(user)
    if not subscription and not user["keyEncrypted"]:
        raise Fatal("Aucune clé API Claude sur ce compte. Ajoute-la dans Compte, puis relance l'analyse.")
    client = None if subscription else anthropic.Anthropic(api_key=decrypt(user["keyEncrypted"], os.environ["MASTER_KEY"]))
    parts = slices(transcript)
    context = winners(conn, user["id"])
    moments = []
    for i, part in enumerate(parts):
        if subscription:  # pas de facture : ni budget ni coût, seulement les tokens pour mémoire
            found, tokens_in, tokens_out = claude_cli(MOMENTS_PROMPT, context + format_slice(part), MOMENTS_SCHEMA)
            conn.execute(
                'INSERT INTO "Usage" (id, "userId", model, "inputTokens", "outputTokens", "costUsd") VALUES (%s, %s, %s, %s, %s, 0)',
                [uuid.uuid4().hex, user["id"], CLAUDE_MODEL, tokens_in, tokens_out],
            )
            if found is None:
                notes.append(f"Claude n'a pas pu analyser la tranche qui commence à {int(part[0][0] // 60)} min.")
            else:
                moments += clean_moments(found.get("moments", []), part[0][0], min(duration, part[-1][0] + 60))
            on_progress((i + 1) / len(parts))
            continue
        spent = conn.execute(
            f'SELECT COALESCE(SUM("costUsd"), 0) AS total FROM "Usage" WHERE "userId" = %s AND "createdAt" >= date_trunc(\'month\', {NOW})', [user["id"]],
        ).fetchone()["total"]
        if spent >= user["monthlyBudgetUsd"]:
            notes.append("Budget Claude mensuel atteint : l'analyse par Claude s'est arrêtée avant la fin. Augmente-le dans Compte pour continuer.")
            break
        try:
            response = client.beta.messages.create(
                model=CLAUDE_MODEL, max_tokens=16000,
                betas=["server-side-fallback-2026-07-01"], fallbacks="default",  # si le modèle décline, l'API bascule seule sur un autre
                system=MOMENTS_PROMPT,
                messages=[{"role": "user", "content": context + format_slice(part)}],
                output_config={"effort": "medium", "format": {"type": "json_schema", "schema": MOMENTS_SCHEMA}},
            )
        except anthropic.AuthenticationError:
            raise Fatal("Clé Claude refusée par Anthropic. Remplace-la dans Compte, puis relance l'analyse.")
        except anthropic.PermissionDeniedError as e:
            raise Fatal(f"Anthropic refuse cette requête avec ta clé : {e.message}")
        except anthropic.BadRequestError as e:
            raise Fatal(f"Requête refusée par Anthropic : {e.message}")
        except (anthropic.RateLimitError, anthropic.APIConnectionError, anthropic.APIStatusError) as e:
            raise RuntimeError(f"Anthropic est injoignable ou limite le débit ({type(e).__name__}). Nouvelle tentative plus tard.")

        usage = response.usage
        tokens_in = usage.input_tokens + (usage.cache_creation_input_tokens or 0) + (usage.cache_read_input_tokens or 0)
        conn.execute(
            'INSERT INTO "Usage" (id, "userId", model, "inputTokens", "outputTokens", "costUsd") VALUES (%s, %s, %s, %s, %s, %s)',
            [uuid.uuid4().hex, user["id"], response.model, tokens_in, usage.output_tokens, cost_usd(response.model, tokens_in, usage.output_tokens)],
        )
        if response.stop_reason in ("refusal", "max_tokens"):
            notes.append(f"Claude n'a pas pu analyser la tranche qui commence à {int(part[0][0] // 60)} min.")
        else:
            text = next((b.text for b in response.content if b.type == "text"), "{}")
            try:
                found = json.loads(text).get("moments", [])
            except (json.JSONDecodeError, AttributeError):
                found = []
            moments += clean_moments(found, part[0][0], min(duration, part[-1][0] + 60))
        on_progress((i + 1) / len(parts))
    return moments


def analyze(conn, job):
    """Détecte les meilleurs moments d'une source : signaux, score par tranche de 10 s, clips candidats."""
    src = conn.execute('SELECT * FROM "Source" WHERE id = %s AND status = %s', [job["payload"]["sourceId"], "ready"]).fetchone()
    if src is None:  # supprimée entre-temps
        return
    progress = make_progress(conn, job)
    file, duration = DATA / src["filePath"], src["duration"] or 0
    use_claude = bool(job["payload"].get("claude"))
    buckets = math.ceil(duration / BUCKET)
    notes: list[str] = []
    signals: dict[str, list[float]] = {}

    per_second = audio_per_second(file, duration, lambda f: progress(f * (10 if use_claude else 90)))
    if per_second:
        signals["audio"] = normalize(bucket_mean(per_second))
    else:
        notes.append("Pas de piste audio : aucun signal sonore.")

    if src["kind"] == "youtube" and src["url"]:
        try:
            heat = youtube_heatmap(src["url"])
        except Exception:  # signal facultatif : une panne de YouTube ne doit pas faire échouer l'analyse
            heat = []
        if heat:
            signals["heatmap"] = normalize(spread(heat, buckets))
        else:
            notes.append("YouTube ne fournit pas de courbe « Most replayed » pour cette vidéo (trop récente ou pas assez vue).")
    if src["kind"] in ("twitch", "kick"):
        notes.append("Twitch et Kick n'exposent pas de vraie courbe des moments les plus regardés : le score est une approximation.")
    if src["kind"] == "twitch" and src["url"]:
        try:
            clips = twitch_clips(src["url"])
        except Exception:
            clips = None
            notes.append("L'API Twitch n'a pas répondu : les clips des viewers ne sont pas pris en compte.")
        else:
            if clips is None:
                notes.append("Clips des viewers non pris en compte : TWITCH_CLIENT_ID et TWITCH_CLIENT_SECRET ne sont pas configurés sur le serveur.")
            elif clips:
                signals["clips"] = normalize(spread(clips, buckets))

    moments = []
    if use_claude:
        row = conn.execute('SELECT transcript FROM "Analysis" WHERE "sourceId" = %s', [src["id"]]).fetchone()
        transcript = row["transcript"] if row and row["transcript"] else None
        if transcript is None:
            folder = DATA / src["userId"] / "sources" / src["id"]
            transcript = transcribe_source(file, duration, folder, lambda f: progress(10 + f * 70))
            # Enregistré tout de suite : une nouvelle tentative ou une nouvelle analyse ne retranscrit pas.
            conn.execute(
                f'INSERT INTO "Analysis" ("sourceId", "userId", transcript, signals, scores, notes, "updatedAt") VALUES (%s, %s, %s, %s, %s, %s, {NOW}) '
                'ON CONFLICT ("sourceId") DO UPDATE SET transcript = EXCLUDED.transcript',
                [src["id"], src["userId"], Jsonb(transcript), Jsonb({}), Jsonb([]), Jsonb([])],
            )
        progress(80)
        if transcript:
            user = conn.execute('SELECT * FROM "User" WHERE id = %s', [src["userId"]]).fetchone()
            moments = claude_moments(conn, user, [tuple(line) for line in transcript], duration, lambda f: progress(80 + f * 18), notes)
            if moments:
                signals["claude"] = spread([(m["start"], m["end"], m["score"] / 100) for m in moments], buckets)
        else:
            notes.append("Aucune parole détectée : Claude n'a rien à lire.")

    scores = combine(signals)
    candidates = build_candidates(scores, signals, moments, duration)
    updated = conn.execute(
        f'INSERT INTO "Analysis" ("sourceId", "userId", signals, scores, notes, "updatedAt") VALUES (%s, %s, %s, %s, %s, {NOW}) '
        f'ON CONFLICT ("sourceId") DO UPDATE SET signals = EXCLUDED.signals, scores = EXCLUDED.scores, notes = EXCLUDED.notes, "updatedAt" = {NOW}',
        [src["id"], src["userId"], Jsonb({name: [round(v, 3) for v in values] for name, values in signals.items()}), Jsonb(scores), Jsonb(notes)],
    )
    conn.execute('DELETE FROM "Candidate" WHERE "sourceId" = %s', [src["id"]])
    for c in candidates:
        conn.execute(
            'INSERT INTO "Candidate" (id, "userId", "sourceId", start, "end", score, title, reason, origin) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)',
            [uuid.uuid4().hex, src["userId"], src["id"], c["start"], c["end"], c["score"], c["title"], c["reason"], c["origin"]],
        )
    watched = job["payload"].get("watchId") and conn.execute('SELECT * FROM "Watch" WHERE id = %s', [job["payload"]["watchId"]]).fetchone()
    if watched:  # chaîne suivie : les meilleurs moments deviennent des clips, que le pilote automatique publiera
        best = sorted(candidates, key=lambda c: -c["score"])[:watched["clips"]]
        for c in best:
            clip_id = uuid.uuid4().hex
            conn.execute('INSERT INTO "Clip" (id, "userId", "sourceId", title, start, "end", edit, score) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)',
                         [clip_id, src["userId"], src["id"], c["title"][:150], c["start"], min(c["end"], c["start"] + MAX_CLIP_SECONDS),
                          Jsonb(watched["edit"]), c["score"]])
            conn.execute('INSERT INTO "Job" (id, "userId", "clipId", type, payload) VALUES (%s, %s, %s, %s, %s)',
                         [uuid.uuid4().hex, src["userId"], clip_id, "render", Jsonb({"clipId": clip_id})])
        if best:
            push(conn, src["userId"], f"{watched['name']} : nouvelle vidéo", f"{len(best)} clips en préparation : {src['title'][:80]}", "/app/videos")
    elif candidates:
        push(conn, src["userId"], "Moments à valider", f"{len(candidates)} moments trouvés dans {src['title'][:80]}", "/app/valider")


def account_token(conn, account: dict) -> str:
    """Jeton d'accès d'un compte de réseau, renouvelé et enregistré s'il est bientôt périmé.

    account : ligne avec accountId, provider, accessToken, refreshToken, expiresAt.
    """
    token = decrypt(account["accessToken"])
    # Instagram (jeton de 60 jours) : renouvelé dès qu'il reste moins d'une semaine.
    margin = timedelta(days=7) if account["provider"] == "instagram" else timedelta(minutes=5)
    now = datetime.now(timezone.utc).replace(tzinfo=None)  # la base stocke des dates UTC sans fuseau
    if account["expiresAt"] and account["expiresAt"] - margin < now:
        if account["provider"] == "instagram" and account["expiresAt"] < now:
            raise Fatal("L'autorisation Instagram a expiré. Reconnecte ce compte dans Réseaux.")
        token, renewal, seconds = networks.refresh(account["provider"], token, decrypt(account["refreshToken"]) if account["refreshToken"] else None)
        conn.execute(
            'UPDATE "Account" SET "accessToken" = %s, "refreshToken" = %s, "expiresAt" = %s WHERE id = %s',
            [encrypt(token), encrypt(renewal) if renewal else None, now + timedelta(seconds=seconds), account["accountId"]],
        )
    return token


def publish(conn, job):
    """Publie un clip sur un compte de réseau social, à l'heure prévue (le job attend dans la file jusque-là)."""
    pub = conn.execute(
        'SELECT p.*, c."outputPath", c."coverAt", a.provider, a."externalId" AS "accountExternalId", a."accessToken", a."refreshToken", a."expiresAt" '
        'FROM "Publication" p JOIN "Clip" c ON c.id = p."clipId" JOIN "Account" a ON a.id = p."accountId" WHERE p.id = %s',
        [job["payload"]["publicationId"]],
    ).fetchone()
    if pub is None or pub["status"] not in ("scheduled", "publishing"):  # annulée ou déjà traitée
        return
    if not pub["outputPath"]:
        raise Fatal("Le clip n'est pas rendu. Refais son rendu, puis replanifie.")
    conn.execute('UPDATE "Publication" SET status = %s, error = NULL WHERE id = %s', ["publishing", pub["id"]])

    token = account_token(conn, pub)

    file = DATA / pub["outputPath"]
    cover_ms = round(pub["coverAt"] * 1000) if pub["coverAt"] is not None else None
    if pub["provider"] == "youtube":
        result = networks.youtube(token, file, pub["title"], pub["description"], cover=DATA / pub["userId"] / "clips" / pub["clipId"] / "cover.jpg",
                                  kids=bool(pub["madeForKids"]), privacy=pub["youtubePrivacy"])
    elif pub["provider"] == "tiktok":
        # Sans réglages choisis par l'utilisateur (pilote, calendrier) : brouillon, il valide lui-même dans l'appli TikTok.
        result = networks.tiktok(token, file, pub["description"], draft=bool(pub["tiktokSound"].strip()) or not pub["tiktok"],
                                 cover_ms=cover_ms, settings=pub["tiktok"])
    elif pub["provider"] == "x":
        result = networks.x(token, file, pub["description"])
    else:
        url = f'{os.environ.get("APP_URL", "http://localhost:3000").rstrip("/")}/api/public/{pub["id"]}/{networks.public_token(pub["id"])}'
        result = networks.instagram(token, pub["accountExternalId"], url, pub["description"], cover_ms)
    status, link, note, external = result
    conn.execute('UPDATE "Publication" SET status = %s, "postUrl" = %s, note = %s, "externalId" = %s, error = NULL WHERE id = %s',
                 [status, link, note, external, pub["id"]])


def stats(conn, job):
    """Relit les vues et les « J'aime » des posts publiés d'un utilisateur, là où l'API du réseau le permet."""
    rows = conn.execute(
        'SELECT p.id, p."externalId", a.id AS "accountId", a.provider, a."accessToken", a."refreshToken", a."expiresAt" '
        'FROM "Publication" p JOIN "Account" a ON a.id = p."accountId" '
        "WHERE p.\"userId\" = %s AND p.status = 'published' AND p.\"externalId\" IS NOT NULL AND a.provider IN ('youtube', 'instagram')",
        [job["userId"]],
    ).fetchall()
    accounts: dict[str, list[dict]] = {}
    for row in rows:
        accounts.setdefault(row["accountId"], []).append(row)
    for posts in accounts.values():
        try:  # un compte déconnecté ou en panne ne bloque pas les autres
            token = account_token(conn, posts[0])
            if posts[0]["provider"] == "youtube":
                found = {}
                for i in range(0, len(posts), 50):
                    found.update(networks.youtube_stats(token, [p["externalId"] for p in posts[i:i + 50]]))
            else:
                found = {p["externalId"]: networks.instagram_stats(token, p["externalId"]) for p in posts}
        except Exception:
            traceback.print_exc()
            continue
        for post in posts:
            if post["externalId"] in found:
                views, likes = found[post["externalId"]]
                conn.execute(f'UPDATE "Publication" SET views = %s, likes = %s, "statsAt" = {NOW} WHERE id = %s', [views, likes, post["id"]])


def purge(conn):
    """Supprime les fichiers des sources plus vieilles que le délai choisi par leur propriétaire. Les clips rendus restent."""
    old = conn.execute(
        f'''SELECT s.id, s."userId" FROM "Source" s JOIN "User" u ON u.id = s."userId"
        WHERE u."purgeDays" IS NOT NULL AND s.status = 'ready' AND s."createdAt" < {NOW} - u."purgeDays" * interval '1 day'
          AND NOT EXISTS (
            SELECT 1 FROM "Job" j WHERE j.status IN ('queued', 'running') AND j.type <> 'publish'
              AND (j."sourceId" = s.id OR j."clipId" IN (SELECT c.id FROM "Clip" c WHERE c."sourceId" = s.id))
          )'''
    ).fetchall()
    for source in old:
        shutil.rmtree(DATA / source["userId"] / "sources" / source["id"], ignore_errors=True)
        conn.execute('UPDATE "Source" SET status = %s, "filePath" = NULL, "proxyPath" = NULL, "sizeBytes" = 0 WHERE id = %s', ["purged", source["id"]])
        print(f"Source {source['id']} purgée.", flush=True)
    # Envois abandonnés depuis plus d'un jour : ils comptent dans le quota tant qu'ils existent.
    for part in DATA.glob("*/uploads/*.part"):
        if time.time() - part.stat().st_mtime > 24 * 3600:
            part.unlink(missing_ok=True)


HANDLERS = {"ingest": ingest, "render": render, "analyze": analyze, "publish": publish, "stats": stats}


PARIS = ZoneInfo("Europe/Paris")
# Plafonds par compte sur 24 heures (même table que DAILY_LIMITS dans web/lib/publish.ts).
DAILY_LIMITS = {"youtube": 100, "tiktok": 5, "instagram": 100, "x": 100}
AUTOPILOT_HOURS = 48  # le pilote remplit le calendrier jusqu'à cette distance


def autopilot_slots(rule: dict, start: datetime, end: datetime) -> list[datetime]:
    """Créneaux de la règle (heures de Paris) dans ]start, end], en UTC sans fuseau comme la base.

    daily : chaque jour aux heures données. interval : toutes les `hours` heures à partir de `from` h, jusqu'à `to` h.
    Les créneaux sont calés sur la journée, pas sur l'instant du calcul : deux passages donnent les mêmes heures.
    """
    first = start.replace(tzinfo=timezone.utc).astimezone(PARIS).date()
    last = end.replace(tzinfo=timezone.utc).astimezone(PARIS).date()
    slots = []
    day = first
    while day <= last:
        midnight = datetime(day.year, day.month, day.day, tzinfo=PARIS)
        if rule.get("mode") == "interval":
            hours = float(rule.get("hours") or 0)
            if hours <= 0:
                return []
            minutes, stop = float(rule.get("from", 8)) * 60, float(rule.get("to", 22)) * 60
            while minutes <= stop:
                slots.append(midnight + timedelta(minutes=minutes))
                minutes += hours * 60
        else:
            for t in rule.get("times") or []:
                try:
                    h, m = (int(x) for x in str(t).split(":")[:2])
                    slots.append(datetime(day.year, day.month, day.day, h, m, tzinfo=PARIS))
                except ValueError:
                    continue
        day += timedelta(days=1)
    utc_slots = (s.astimezone(timezone.utc).replace(tzinfo=None) for s in slots)
    return sorted(s for s in utc_slots if start < s <= end)


def caption(text: dict | None) -> str:
    """Légende finale : texte suivi des hashtags (comme caption() dans web/lib/publish.ts)."""
    if not text:
        return ""
    tags = " ".join("#" + re.sub(r"\s+", "", str(h).lstrip("#")) for h in text.get("hashtags") or [])
    return "\n\n".join(p for p in [str(text.get("description") or "").strip(), tags] if p)


def autopilot_texts(provider: str, title: str, meta: dict | None, extra: str) -> tuple[str, str]:
    """(titre, description) d'une publication du pilote : textes proposés par Claude s'il y en a, sinon le titre du clip."""
    meta = meta or {}

    def add(body: str) -> str:
        return "\n\n".join(p for p in [body, extra.strip()] if p)

    if provider == "youtube":
        shorts = meta.get("shorts") or {}
        return str(shorts.get("title") or title)[:100], add(caption(shorts))[:4000]
    if provider == "x":
        return "", add(str((meta.get("tiktok") or {}).get("title") or title))[:280]
    return "", add(caption(meta.get("tiktok" if provider == "tiktok" else "reels")) or title)[:2200]


def autopilot(conn):
    """Remplit les créneaux libres des 48 prochaines heures avec les clips rendus jamais publiés, les mieux notés d'abord."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for pilot in conn.execute('SELECT * FROM "Autopilot" WHERE "on"').fetchall():
        accounts = conn.execute('SELECT id, provider FROM "Account" WHERE "userId" = %s AND id = ANY(%s)',
                                [pilot["userId"], pilot["accountIds"]]).fetchall()
        if not accounts:
            continue
        ids = [a["id"] for a in accounts]
        for slot in autopilot_slots(pilot["rule"] or {}, now + timedelta(minutes=5), now + timedelta(hours=AUTOPILOT_HOURS)):
            taken = conn.execute(
                'SELECT 1 FROM "Publication" WHERE "accountId" = ANY(%s) AND status <> %s AND "scheduledAt" BETWEEN %s AND %s LIMIT 1',
                [ids, "failed", slot - timedelta(minutes=10), slot + timedelta(minutes=10)],
            ).fetchone()
            if taken:
                continue
            # Vidéos choisies pour ce pilote, sinon toutes celles qu'aucun pilote ne s'est réservées (une autre chaîne).
            if pilot["clipIds"]:
                pick, args = "AND c.id = ANY(%s) ", [pilot["clipIds"]]
            else:
                pick, args = 'AND NOT EXISTS (SELECT 1 FROM "Autopilot" o WHERE o."userId" = c."userId" AND c.id = ANY(o."clipIds")) ', []
            clip = conn.execute(
                'SELECT id, title, meta FROM "Clip" c WHERE "userId" = %s AND status = %s '
                "AND (review IS NULL OR review = 'approved') "  # clip soumis à un client : seulement une fois approuvé
                'AND NOT EXISTS (SELECT 1 FROM "Publication" p WHERE p."clipId" = c.id) ' + pick +
                """ORDER BY COALESCE(score, -1) DESC, "createdAt" LIMIT 1""",
                [pilot["userId"], "rendered", *args],
            ).fetchone()
            if clip is None:  # réserve vide
                break
            for account in accounts:
                busy = conn.execute(
                    'SELECT COUNT(*) AS n FROM "Publication" WHERE "accountId" = %s AND status <> %s AND "scheduledAt" BETWEEN %s AND %s',
                    [account["id"], "failed", slot - timedelta(hours=24), slot + timedelta(hours=24)],
                ).fetchone()["n"]
                if busy >= DAILY_LIMITS.get(account["provider"], 100):
                    continue
                title, description = autopilot_texts(account["provider"], clip["title"], clip["meta"], pilot["text"])
                publication = uuid.uuid4().hex
                conn.execute(
                    'INSERT INTO "Publication" (id, "userId", "clipId", "accountId", "scheduledAt", title, description) '
                    "VALUES (%s, %s, %s, %s, %s, %s, %s)",
                    [publication, pilot["userId"], clip["id"], account["id"], slot, title, description],
                )
                conn.execute(
                    'INSERT INTO "Job" (id, "userId", "clipId", type, payload, "runAt") VALUES (%s, %s, %s, %s, %s, %s)',
                    [uuid.uuid4().hex, pilot["userId"], clip["id"], "publish", Jsonb({"publicationId": publication}), slot],
                )
            print(f"Pilote {pilot['id']} : clip {clip['id']} à {slot}.", flush=True)


def spaced(n: int) -> str:
    return f"{n:,}".replace(",", " ")


def digest_text(s: dict, app: str) -> str:
    """Corps du résumé de la semaine. s : published, views, best (titre, vues) ou None, scheduled, reserve, failed."""
    lines = [f"Cette semaine sur Hooklip : {s['published']} vidéo(s) publiée(s)" + (f", {spaced(s['views'])} vues relevées." if s["views"] else ".")]
    if s["best"]:
        lines.append(f"Meilleur post : « {s['best'][0]} » ({spaced(s['best'][1])} vues).")
    lines.append(f"À venir : {s['scheduled']} publication(s) programmée(s) sur les 7 prochains jours.")
    lines.append(f"En réserve : {s['reserve']} vidéo(s) prête(s) jamais publiée(s)." + (" Pense à en préparer d'autres." if s["reserve"] < 3 else ""))
    if s["failed"]:
        lines.append(f"Attention : {s['failed']} publication(s) en échec, à relancer depuis le calendrier.")
    lines += ["", f"Tout voir : {app}/app", "", "Pour ne plus recevoir ce résumé : page Compte, « Résumé de la semaine »."]
    return "\n".join(lines)


DIGEST_FOOTER = "Tu reçois ce résumé chaque lundi. Pour l'arrêter : page Compte de Hooklip, « Résumé de la semaine »."


def digest_html(s: dict, app: str) -> str:
    """Même contenu que digest_text, mis en forme : tuile des vues, compteurs en grille, alertes."""
    callouts = []
    if s["failed"]:
        callouts.append(("À corriger", f"{s['failed']} publication(s) en échec cette semaine : relance-les depuis le calendrier.", "red"))
    if s["reserve"] < 3:
        callouts.append(("Réserve presque vide", "Prépare de nouveaux clips pour garder ton rythme de publication.", "amber"))
    best = f"Meilleur post : « {s['best'][0]} », {spaced(s['best'][1])} vues" if s["best"] else ""
    return render_email(
        preheader=f"{s['published']} vidéo(s) publiée(s), {spaced(s['views'])} vues cette semaine.",
        title="Ta semaine sur Hooklip",
        hero=("Vues relevées sur 7 jours", spaced(s["views"]), best),
        stats=[(str(s["published"]), "publiées cette semaine", "#059669"), (str(s["scheduled"]), "programmées sur 7 jours", "#7c3aed"),
               (str(s["reserve"]), "en réserve, jamais publiées", "#0f172a"), (str(s["failed"]), "en échec", "#dc2626" if s["failed"] else "#0f172a")],
        callouts=callouts,
        button=("Ouvrir Hooklip", f"{app}/app"),
        footer=DIGEST_FOOTER,
    )


def failure_mail(message: str, app: str) -> tuple[str, str]:
    """(texte, HTML) de l'alerte envoyée quand une publication planifiée échoue."""
    text = (f"Une publication planifiée n'a pas pu partir.\n\nRaison : {message}\n\n"
            f"Tu peux la relancer ou télécharger le clip pour le publier à la main : {app}/app/calendrier\n")
    html = render_email(
        preheader="Une publication planifiée n'a pas pu partir.",
        title="Une publication a échoué",
        paragraphs=["Une publication planifiée n'a pas pu partir. Tu peux la relancer depuis le calendrier, ou télécharger le clip pour le publier à la main."],
        callouts=[("Raison donnée par le réseau", message, "red")],
        button=("Ouvrir le calendrier", f"{app}/app/calendrier"),
        footer="Hooklip te prévient dès qu'une publication échoue.",
    )
    return text, html


def digest(conn):
    """Le lundi à partir de 8 h (Paris), un résumé de la semaine à chaque utilisateur qui a déjà publié et ne l'a pas désactivé."""
    local = datetime.now(PARIS)
    if local.weekday() != 0 or local.hour < 8:
        return
    users = conn.execute(
        f"""SELECT u.id, u.email FROM "User" u WHERE u."weeklyDigest" AND (u."digestAt" IS NULL OR u."digestAt" < {NOW} - interval '6 days')
        AND EXISTS (SELECT 1 FROM "Publication" p WHERE p."userId" = u.id)"""
    ).fetchall()
    app = os.environ.get("APP_URL", "http://localhost:3000").rstrip("/")
    week = f"""p."userId" = %s AND p."scheduledAt" > {NOW} - interval '7 days' AND p."scheduledAt" <= {NOW}"""
    for user in users:
        row = conn.execute(
            "SELECT COUNT(*) FILTER (WHERE status IN ('published', 'draft_sent')) AS published, COALESCE(SUM(views), 0) AS views, "
            f"""COUNT(*) FILTER (WHERE status = 'failed') AS failed FROM "Publication" p WHERE {week}""",
            [user["id"]],
        ).fetchone()
        best = conn.execute(
            f'SELECT c.title, p.views FROM "Publication" p JOIN "Clip" c ON c.id = p."clipId" WHERE {week} AND p.views > 0 ORDER BY p.views DESC LIMIT 1',
            [user["id"]],
        ).fetchone()
        scheduled = conn.execute(
            f"""SELECT COUNT(*) AS n FROM "Publication" WHERE "userId" = %s AND status = 'scheduled' AND "scheduledAt" <= {NOW} + interval '7 days'""",
            [user["id"]],
        ).fetchone()["n"]
        reserve = conn.execute(
            'SELECT COUNT(*) AS n FROM "Clip" c WHERE "userId" = %s AND status = %s AND NOT EXISTS (SELECT 1 FROM "Publication" p WHERE p."clipId" = c.id)',
            [user["id"], "rendered"],
        ).fetchone()["n"]
        summary = {"published": row["published"], "views": row["views"], "failed": row["failed"], "scheduled": scheduled, "reserve": reserve,
                   "best": (best["title"], best["views"]) if best else None}
        # Marqué envoyé même sans SMTP : pas de nouvel essai toutes les 10 minutes.
        conn.execute(f'UPDATE "User" SET "digestAt" = {NOW} WHERE id = %s', [user["id"]])
        try:
            networks.send_mail(user["email"], "Hooklip : ta semaine", digest_text(summary, app), digest_html(summary, app))
        except Exception:
            traceback.print_exc()


def winners(conn, user_id: str) -> str:
    """Boucle de retour : les posts qui ont le mieux marché, donnés à Claude pour orienter le choix des moments."""
    rows = conn.execute(
        'SELECT c.title, MAX(p.views) AS views FROM "Publication" p JOIN "Clip" c ON c.id = p."clipId" '
        'WHERE p."userId" = %s AND p.views > 0 GROUP BY c.id, c.title ORDER BY views DESC LIMIT 5',
        [user_id],
    ).fetchall()
    if len(rows) < 2:
        return ""
    lines = "\n".join(f"- « {r['title']} » : {r['views']} vues" for r in rows)
    return ("Les clips de ce créateur qui ont le mieux marché (indication, pas une règle) :\n" + lines
            + "\nFavorise les moments du même genre, sans écarter un moment fort d'un autre genre.\n\nTranscript :\n")


RECO_KEEP = 30  # clips gardés par niche et par relevé
PERIOD_DAYS = {"day": 1, "week": 7}


def utc(text: str) -> datetime:
    """Date ISO en UTC sans fuseau, comme les colonnes timestamp de Prisma."""
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)


def niche_clips(niche: dict) -> list[dict]:
    """Clips les plus vus d'une catégorie Twitch ou Kick sur la période de la niche."""
    if niche["platform"] == "twitch":
        if not twitch_configured():
            raise Fatal("Twitch n'est pas encore configuré sur Hooklip.")
        since = datetime.now(timezone.utc) - timedelta(days=PERIOD_DAYS.get(niche["period"], 1))
        # Helix renvoie les clips de la période les plus vus d'abord ; la langue est celle de la chaîne.
        clips = helix("clips", {"game_id": niche["categoryId"], "first": 100, "started_at": since.strftime("%Y-%m-%dT%H:%M:%SZ")})
        return [{
            "externalId": c["id"], "url": c["url"], "title": c["title"], "channel": c["broadcaster_name"], "views": c["view_count"],
            "seconds": c["duration"], "thumbnailUrl": c["thumbnail_url"], "language": c.get("language") or "", "clipCreatedAt": utc(c["created_at"]),
        } for c in clips if not niche["language"] or c.get("language") == niche["language"]]

    # shortcut: API non documentée du site Kick. L'API officielle n'expose pas les clips.
    slug = urllib.parse.quote(niche["categoryId"])
    data = http_json(f"https://kick.com/api/v2/categories/{slug}/clips", {"sort": "view", "time": niche["period"]},
                     {"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
    return [{
        "externalId": c["id"], "url": f'https://kick.com/{c["channel"]["slug"]}/clips/{c["id"]}', "title": c["title"],
        "channel": c["channel"]["username"], "views": c.get("view_count") or c.get("views") or 0, "seconds": c["duration"],
        "thumbnailUrl": c.get("thumbnail_url") or "", "language": "", "clipCreatedAt": utc(c["created_at"]),
    } for c in data.get("clips", []) if c.get("privacy", "public") == "public" and c.get("channel")]


def recommend(conn):
    """Relève les niches dont le dernier passage date de plus de `everyHours` heures."""
    due = conn.execute(
        f'SELECT * FROM "Niche" WHERE "fetchedAt" IS NULL OR "fetchedAt" < {NOW} - "everyHours" * interval \'1 hour\' '
        'ORDER BY "fetchedAt" NULLS FIRST LIMIT 5'
    ).fetchall()
    for niche in due:
        try:
            clips = sorted(niche_clips(niche), key=lambda c: -c["views"])[:RECO_KEEP]
            error = None
        except Fatal as e:
            clips, error = [], str(e)
        except Exception as e:
            traceback.print_exc()
            clips, error = [], f"{niche['platform'].capitalize()} n'a pas répondu ({type(e).__name__}). Nouvel essai au prochain relevé."
        for c in clips:
            conn.execute(
                'INSERT INTO "Recommendation" (id, "userId", "nicheId", platform, "externalId", url, title, channel, views, seconds, '
                '"thumbnailUrl", language, "clipCreatedAt", "fetchedAt") VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, ' + NOW + ') '
                'ON CONFLICT ("userId", platform, "externalId") DO UPDATE SET views = EXCLUDED.views, title = EXCLUDED.title, '
                '"fetchedAt" = EXCLUDED."fetchedAt"',
                [uuid.uuid4().hex, niche["userId"], niche["id"], niche["platform"], c["externalId"], c["url"], c["title"][:300],
                 c["channel"][:100], int(c["views"]), float(c["seconds"]), c["thumbnailUrl"], c["language"], c["clipCreatedAt"]],
            )
        conn.execute(f'UPDATE "Niche" SET "fetchedAt" = {NOW}, error = %s WHERE id = %s', [error, niche["id"]])
        print(f"Niche {niche['id']} : {error or f'{len(clips)} clips.'}", flush=True)
    # Un clip qui n'est plus remonté depuis une semaine n'est plus d'actualité (les importés restent).
    conn.execute(f'DELETE FROM "Recommendation" WHERE status <> \'imported\' AND "fetchedAt" < {NOW} - interval \'7 days\'')


# --- Chaînes suivies ---

WATCH_EVERY = "1 hour"
WATCH_IMPORTS = 2  # vidéos importées au plus par relevé : une chaîne qui publie en rafale ne vide pas le quota d'un coup
MAX_CLIP_SECONDS = 180  # même limite que web/lib/upload.ts


def channel_videos(url: str) -> list[dict]:
    """Dernières vidéos d'une chaîne (liste à plat, sans téléchargement) : id, url, titre, en direct ou non."""
    options = {"extract_flat": "in_playlist", "playlistend": 10, "quiet": True, "no_warnings": True, "skip_download": True}
    cookies = None
    if YOUTUBE_COOKIES.is_file() and "youtube" in url:
        fd, name = tempfile.mkstemp(suffix=".txt")
        os.close(fd)
        cookies = Path(name)
        shutil.copyfile(YOUTUBE_COOKIES, cookies)  # yt-dlp réécrit le fichier : il travaille sur une copie
        options["cookiefile"] = str(cookies)
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=False)
    except yt_dlp.utils.DownloadError as e:
        raise RuntimeError(f"Chaîne illisible : {str(e)[-200:]}")
    finally:
        if cookies:
            cookies.unlink(missing_ok=True)
    return channel_entries(info, url)


def channel_entries(info: dict, url: str) -> list[dict]:
    """Entrées de yt-dlp ramenées à : id, url, titre, live (direct en cours ou annoncé)."""
    out = []
    for e in info.get("entries") or []:
        if not e or not e.get("id"):
            continue
        link = e.get("url") or ""
        if not link.startswith("http") and "youtube" in url:
            link = f"https://www.youtube.com/watch?v={e['id']}"
        out.append({"id": str(e["id"]), "url": link, "title": (e.get("title") or link)[:200],
                    "live": e.get("live_status") in ("is_live", "is_upcoming", "post_live")})
    return out


def new_entries(entries: list[dict], seen: list[str], limit: int = WATCH_IMPORTS) -> list[dict]:
    """Vidéos jamais vues et terminées (pas un direct en cours), les plus récentes d'abord dans `entries` ; rendues de la plus ancienne à la plus récente."""
    fresh = [e for e in entries if e["id"] not in seen and not e["live"] and e["url"].startswith("http")]
    return list(reversed(fresh[:limit]))


def watch(conn):
    """Relève une chaîne suivie dont le dernier relevé date de plus d'une heure, et importe ses nouvelles vidéos."""
    row = conn.execute(
        f'SELECT * FROM "Watch" WHERE "checkedAt" IS NULL OR "checkedAt" < {NOW} - interval \'{WATCH_EVERY}\' ORDER BY "checkedAt" NULLS FIRST LIMIT 1'
    ).fetchone()
    if row is None:
        return
    seen, error = list(row["seen"] or []), None
    try:
        entries = channel_videos(row["url"])
        # Premier relevé réussi : les vidéos déjà en ligne sont notées comme vues, rien n'est importé.
        first = row["checkedAt"] is None or (not seen and row["error"] is not None)
        fresh = [] if first else new_entries(entries, seen)
        if fresh and free_quota(conn, row["userId"]) <= 0:
            raise Fatal("Quota de stockage plein : nouvelles vidéos non importées.")
        for e in fresh:
            source_id = uuid.uuid4().hex
            conn.execute('INSERT INTO "Source" (id, "userId", kind, url, title, status, "watchId") VALUES (%s, %s, %s, %s, %s, %s, %s)',
                         [source_id, row["userId"], row["platform"], e["url"], e["title"], "downloading", row["id"]])
            conn.execute('INSERT INTO "Job" (id, "userId", "sourceId", type, payload) VALUES (%s, %s, %s, %s, %s)',
                         [uuid.uuid4().hex, row["userId"], source_id, "ingest", Jsonb({"sourceId": source_id, "watchId": row["id"]})])
        # Les directs en cours ne sont pas notés : leur rediffusion sera importée une fois terminée.
        seen = list(dict.fromkeys([e["id"] for e in entries if not e["live"]] + seen))[:100]
    except Exception as e:
        error = str(e)[:300]
    conn.execute(f'UPDATE "Watch" SET "checkedAt" = {NOW}, error = %s, seen = %s WHERE id = %s', [error, seen, row["id"]])
    print(f"Chaîne {row['id']} : {error or 'relevée'}.", flush=True)


# --- Notifications push ---

VAPID_KEY = DATA / "_admin" / "vapid-private.pem"
VAPID_PUBLIC = DATA / "_admin" / "vapid-public.txt"  # lu par le site pour abonner les navigateurs


def vapid_keys():
    """Clés VAPID des notifications push, créées au premier démarrage dans le volume de données (jamais dans le dépôt)."""
    if VAPID_KEY.is_file() and VAPID_PUBLIC.is_file():
        return
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    VAPID_KEY.parent.mkdir(parents=True, exist_ok=True)
    VAPID_KEY.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    VAPID_KEY.chmod(0o600)
    raw = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    VAPID_PUBLIC.write_text(base64.urlsafe_b64encode(raw).rstrip(b"=").decode())


def push(conn, user_id: str, title: str, body: str, url: str = "/app"):
    """Notification sur les navigateurs abonnés de l'utilisateur. Un abonnement expiré est supprimé ; une panne n'arrête rien."""
    try:
        subs = conn.execute('SELECT * FROM "PushSub" WHERE "userId" = %s', [user_id]).fetchall()
        if not subs or not VAPID_KEY.is_file():
            return
        from pywebpush import WebPushException, webpush

        claims = {"sub": os.environ.get("APP_URL", "https://hooklip.io").rstrip("/")}
        for sub in subs:
            try:
                webpush({"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
                        json.dumps({"title": title, "body": body, "url": url}), vapid_private_key=str(VAPID_KEY),
                        vapid_claims=dict(claims), timeout=10)
            except WebPushException as e:
                if e.response is not None and e.response.status_code in (404, 410):  # navigateur désabonné
                    conn.execute('DELETE FROM "PushSub" WHERE id = %s', [sub["id"]])
                else:
                    traceback.print_exc()
    except Exception:
        traceback.print_exc()


def run(conn, job):
    try:
        HANDLERS[job["type"]](conn, job)
        conn.execute(f'UPDATE "Job" SET status = %s, progress = 100, error = NULL, "updatedAt" = {NOW} WHERE id = %s', ["done", job["id"]])
    except Cancelled:
        print(f"Job {job['id']} annulé.", flush=True)
        if job["type"] == "render" and job["clipId"]:
            clip = conn.execute('SELECT "userId" FROM "Clip" WHERE id = %s', [job["clipId"]]).fetchone()
            if clip is None:  # clip supprimé : ses fichiers partiels aussi
                shutil.rmtree(DATA / job["userId"] / "clips" / job["clipId"], ignore_errors=True)
    except Exception as e:
        if isinstance(e, networks.Refused):
            e = Fatal(str(e))
        traceback.print_exc()
        message = str(e)[:500] or type(e).__name__
        if not isinstance(e, Fatal) and job["attempts"] < MAX_ATTEMPTS:
            # Nouvelle tentative, de plus en plus espacée.
            conn.execute(
                f'UPDATE "Job" SET status = %s, error = %s, "runAt" = {NOW} + %s * interval \'30 seconds\', "updatedAt" = {NOW} WHERE id = %s',
                ["queued", message, job["attempts"], job["id"]],
            )
            return
        conn.execute(f'UPDATE "Job" SET status = %s, error = %s, "updatedAt" = {NOW} WHERE id = %s', ["failed", message, job["id"]])
        if job["sourceId"] and job["type"] == "ingest":
            conn.execute('UPDATE "Source" SET status = %s, error = %s WHERE id = %s', ["error", message, job["sourceId"]])
            # Pas de fichiers orphelins qui occupent le disque sans compter dans le quota.
            src = conn.execute('SELECT "userId" FROM "Source" WHERE id = %s', [job["sourceId"]]).fetchone()
            if src:
                shutil.rmtree(DATA / src["userId"] / "sources" / job["sourceId"], ignore_errors=True)
        if job["type"] == "publish":
            conn.execute('UPDATE "Publication" SET status = %s, error = %s WHERE id = %s', ["failed", message, job["payload"].get("publicationId")])
            try:  # prévenir par email ; un envoi raté ne doit rien casser d'autre
                user = conn.execute('SELECT email FROM "User" WHERE id = %s', [job["userId"]]).fetchone()
                app = os.environ.get("APP_URL", "http://localhost:3000").rstrip("/")
                networks.send_mail(user["email"], "Hooklip : une publication a échoué", *failure_mail(message, app))
            except Exception:
                traceback.print_exc()
            push(conn, job["userId"], "Publication échouée", message[:150], "/app/calendrier")
        if job["clipId"] and job["type"] == "render":
            conn.execute('UPDATE "Clip" SET status = %s, error = %s WHERE id = %s', ["error", message, job["clipId"]])


def main():
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True, row_factory=dict_row) as conn:
        # shortcut: suppose un seul worker. Avec plusieurs, ne relancer que les jobs
        # dont "updatedAt" est vieux (worker mort), pas tous les jobs en cours.
        conn.execute("UPDATE \"Job\" SET status = 'queued' WHERE status = 'running'")
        try:
            vapid_keys()
        except Exception:
            traceback.print_exc()
        print("Worker prêt.", flush=True)
        last_purge = last_reco = 0.0
        while True:
            # Chaque minute : une niche est-elle due ? « Actualiser » dans le site remet fetchedAt à vide.
            if time.time() - last_reco > 60:
                last_reco = time.time()
                for task in (recommend, watch):
                    try:
                        task(conn)
                    except Exception:
                        traceback.print_exc()
            if time.time() - last_purge > float(os.environ.get("PURGE_EVERY_SECONDS", "600")):
                last_purge = time.time()
                for task in (purge, autopilot, digest):  # une tâche en panne ne bloque pas les autres
                    try:
                        task(conn)
                    except Exception:
                        traceback.print_exc()
            job = conn.execute(CLAIM).fetchone()
            if job:
                print(f"Job {job['id']} ({job['type']}), tentative {job['attempts']}", flush=True)
                run(conn, job)
            else:
                time.sleep(1)


if __name__ == "__main__":
    main()

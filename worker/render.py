"""Fonctions pures du rendu : recadrage, silences, sous-titres ASS/SRT, commandes FFmpeg. Testées dans test_worker.py."""

from pathlib import Path

OUT_W, OUT_H = 1080, 1920
# Formats de sortie proposés dans l'éditeur (champ format de lib/edit.ts).
FORMATS = {"9:16": (1080, 1920), "4:5": (1080, 1350), "1:1": (1080, 1080), "16:9": (1920, 1080)}


def out_size(edit: dict) -> tuple[int, int]:
    return FORMATS.get(edit.get("format") or "9:16", (OUT_W, OUT_H))


def even(n: float) -> int:
    """H.264 exige des dimensions paires."""
    return int(n) // 2 * 2


def crop_size(w: int, h: int, out_h: int = OUT_H, out_w: int = OUT_W) -> tuple[int, int]:
    """Plus grande zone au format out_w x out_h (9:16 par défaut) qui tient dans une image w x h."""
    cw = min(even(w), even(h * out_w / out_h))
    ch = min(even(h), even(cw * out_h / out_w))
    return cw, ch


def smooth(points: list[tuple[float, float | None]], dead: float = 0.08, cuts: list[float] = ()) -> list[tuple[float, float]]:
    """Stabilise le suivi du visage.

    points : (temps, centre horizontal du visage entre 0 et 1, ou None si aucun visage).
    Le cadre ne bouge que si le visage s'écarte de plus de `dead` : pas de tremblement.
    cuts : changements de plan. Le cadre y saute d'un coup au lieu de glisser d'un plan à l'autre.
    Aucun visage détecté du tout : cadre centré.
    """
    held = next((x for _, x in points if x is not None), 0.5)
    pending = sorted(cuts)
    out = []
    for t, x in points:
        cut = None
        while pending and pending[0] <= t:
            cut = pending.pop(0)
        if cut is not None and x is not None and x != held:
            out += [(max(cut - 0.01, 0), held), (cut, x)]  # deux points collés : un saut net
            held = x
        elif x is not None and abs(x - held) > dead:
            held = x
        out.append((t, held))
    return out


def crop_x_expr(points: list[tuple[float, float]], w: int, cw: int) -> str:
    """Expression FFmpeg de la position x du cadre (pixels) en fonction du temps `t`.

    Interpolation linéaire entre les points ; constante avant le premier et après le dernier.
    """
    px = [(t, round(min(max(cx * w - cw / 2, 0), w - cw))) for t, cx in points]
    # Ne garder que les points où la position change (et celui juste avant, pour la pente).
    keep = [p for i, p in enumerate(px) if i == 0 or i == len(px) - 1 or px[i - 1][1] != p[1] or px[i + 1][1] != p[1]]
    if len({x for _, x in keep}) <= 1:
        return str(keep[0][1]) if keep else str((w - cw) // 2)

    terms = [f"lt(t,{keep[0][0]:g})*{keep[0][1]}"]
    for (t0, x0), (t1, x1) in zip(keep, keep[1:]):
        inside = f"gte(t,{t0:g})*lt(t,{t1:g})"
        terms.append(f"{inside}*{x0}" if x0 == x1 else f"{inside}*({x0}+({x1 - x0})*(t-{t0:g})/{t1 - t0:g})")
    terms.append(f"gte(t,{keep[-1][0]:g})*{keep[-1][1]}")
    return "+".join(terms)


def keep_intervals(words: list[dict], duration: float, max_gap: float = 0.8, pad: float = 0.15) -> list[tuple[float, float]]:
    """Coupe des silences : les parties à garder, c'est-à-dire la parole avec une petite marge.

    Deux mots séparés par moins de `max_gap` restent dans le même morceau.
    """
    if not words:
        return [(0.0, duration)]
    out: list[tuple[float, float]] = []
    for word in words:
        a, b = max(0.0, word["start"] - pad), min(duration, word["end"] + pad)
        if out and a - out[-1][1] <= max_gap:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return [(round(a, 3), round(b, 3)) for a, b in out]


def remap_time(t: float, keep: list[tuple[float, float]]) -> float:
    """Instant `t` de l'extrait d'origine -> instant dans l'extrait une fois les silences coupés."""
    done = 0.0
    for a, b in keep:
        if t < a:
            return done
        if t <= b:
            return done + t - a
        done += b - a
    return done


def remap_words(words: list[dict], keep: list[tuple[float, float]]) -> list[dict]:
    return [{**w, "start": round(remap_time(w["start"], keep), 3), "end": round(remap_time(w["end"], keep), 3)} for w in words]


def select_expr(keep: list[tuple[float, float]]) -> str:
    return "+".join(f"between(t,{a:g},{b:g})" for a, b in keep)


# Hésitations retirées avec les silences (mots entiers, sans ponctuation, en minuscules).
FILLERS = {"euh", "heu", "euhh", "euuh", "hum", "hmm", "mmh", "bah", "ben", "uh", "um", "uhm", "erm", "er"}


def bare(word: str) -> str:
    """Mot en minuscules, sans accents ni ponctuation : sert aux comparaisons."""
    import unicodedata

    text = unicodedata.normalize("NFD", word.lower())
    return "".join(c for c in text if c.isalnum() and not unicodedata.combining(c))


def is_filler(word: dict) -> bool:
    return bare(word["w"]) in FILLERS


def drop_spans(keep: list[tuple[float, float]], spans: list[tuple[float, float]], min_len: float = 0.05) -> list[tuple[float, float]]:
    """Retire des parties gardées les intervalles `spans` (les hésitations). Les morceaux trop courts disparaissent."""
    out = []
    for a, b in keep:
        pieces = [(a, b)]
        for s, e in spans:
            pieces = [p for x, y in pieces for p in ((x, min(y, s)), (max(x, e), y)) if p[1] - p[0] >= min_len]
        out += pieces
    return [(round(a, 3), round(b, 3)) for a, b in out]


# Emojis posés sur les mots forts (fichiers PNG Noto Emoji, téléchargés dans worker/Dockerfile).
# Un mot correspond s'il est dans la liste, ou s'il commence par une entrée d'au moins 5 lettres (« incroyable » → « incroyablement »).
EMOJIS = {
    "1f4b0": ["argent", "fric", "thune", "euros", "dollars", "million", "millions", "milliard", "money", "cash", "riche", "rich"],
    "1f525": ["feu", "incroyable", "fire", "insane", "chaud", "enorme"],
    "1f602": ["mdr", "ptdr", "lol", "haha", "hahaha", "drole", "marrant", "funny", "rigole"],
    "1f480": ["mort", "morte", "mourir", "dead", "tuer", "killed"],
    "1f631": ["peur", "choque", "flippant", "horreur", "scared", "omg", "terrifiant"],
    "2764": ["amour", "love", "coeur", "adore"],
    "1f62d": ["pleure", "pleurer", "triste", "cry", "crying", "sad"],
    "1f3c6": ["gagne", "gagner", "victoire", "champion", "win", "winner", "record"],
    "1f680": ["fusee", "rocket", "decoller", "rapide", "fast"],
    "1f914": ["pourquoi", "bizarre", "etrange", "why", "weird", "mystere"],
    "1f4af": ["exactement", "exactly", "cent"],
    "26a0": ["attention", "danger", "dangereux", "warning", "careful"],
    "1f355": ["manger", "bouffe", "pizza", "food", "faim"],
    "1f3ae": ["gaming", "game", "manette", "console"],
    "1f92f": ["dingue", "fou", "folle", "crazy", "hallucinant"],
    "1f4aa": ["muscle", "musculation", "strong", "force"],
    "1f440": ["regarde", "regardez", "look", "secret"],
    "1f389": ["bravo", "felicitations", "anniversaire", "party", "fete"],
}


def emoji_for(word: str) -> str | None:
    w = bare(word)
    if len(w) < 3:
        return None
    for code, keys in EMOJIS.items():
        if w in keys or any(len(k) >= 5 and w.startswith(k) for k in keys):
            return code
    return None


def emoji_moments(words: list[dict], limit: int, gap: float = 3.0, show: float = 1.2) -> list[tuple[float, float, str]]:
    """Emojis à afficher : (début, fin, code), au plus `limit`, espacés d'au moins `gap` secondes."""
    out: list[tuple[float, float, str]] = []
    for word in words:
        code = emoji_for(word["w"])
        if code and len(out) < limit and (not out or word["start"] - out[-1][0] >= gap):
            out.append((round(word["start"], 3), round(word["start"] + show, 3), code))
    return out


def spread_translation(segments: list[list[dict]], texts: list[str]) -> list[dict]:
    """Sous-titres traduits : chaque phrase traduite occupe le temps de la phrase d'origine, ses mots répartis à parts égales."""
    out = []
    for seg, text in zip(segments, texts):
        tokens = text.split()
        if not seg or not tokens:
            continue
        a, b = seg[0]["start"], seg[-1]["end"]
        step = (b - a) / len(tokens)
        out += [{"w": t, "start": round(a + i * step, 3), "end": round(a + (i + 1) * step, 3)} for i, t in enumerate(tokens)]
    return out


def loud_peaks(levels: list[float], step: float, count: int, min_gap: float = 4.0) -> list[float]:
    """Instants des `count` moments les plus forts (cris, rires), espacés d'au moins `min_gap` secondes.

    levels : volume par tranche de `step` secondes. Un pic doit dépasser nettement le niveau médian.
    """
    if not levels:
        return []
    floor = sorted(levels)[len(levels) // 2] * 1.5
    picked: list[float] = []
    for i in sorted(range(len(levels)), key=lambda i: -levels[i]):
        if len(picked) >= count or levels[i] <= floor:
            break
        if all(abs(i * step - p) >= min_gap for p in picked):
            picked.append(i * step)
    return sorted(picked)


def group_lines(words: list[dict], max_chars: int = 16, max_gap: float = 0.6) -> list[list[dict]]:
    """Regroupe les mots en lignes courtes, coupées aussi aux silences."""
    lines, current = [], []
    for word in words:
        text = word["w"].strip()
        if not text:
            continue
        length = sum(len(x["w"]) + 1 for x in current) + len(text)
        if current and (length > max_chars or word["start"] - current[-1]["end"] > max_gap):
            lines.append(current)
            current = []
        current.append({**word, "w": text})
    if current:
        lines.append(current)
    return lines


DEFAULT_STYLE = {"preset": "karaoke", "font": "Montserrat", "size": 92, "color": "#FFFF00", "outline": 7, "position": "bottom"}
POSITIONS = {"bottom": (2, 520), "middle": (5, 0), "top": (8, 380)}  # (alignement ASS, marge verticale)
DEFAULT_HOOK = {"font": "Montserrat", "size": 84, "color": "#000000", "bg": "#FFFFFF", "box": True, "position": "top", "upper": False}
HOOK_POSITIONS = {"bottom": (2, 300), "middle": (5, 0), "top": (8, 200)}

STYLE_FORMAT = (
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
    "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding"
)


def _ass_time(t: float) -> str:
    cs = max(0, round(t * 100))
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def _ass_escape(text: str) -> str:
    # Les accolades ouvriraient un bloc de commandes ASS.
    return text.replace("{", "(").replace("}", ")").replace("\n", " ")


def _ass_text(text: str) -> str:
    return _ass_escape(text.upper())


def _bgr(color: str) -> str:
    rgb = color.lstrip("#")
    return (rgb[4:6] + rgb[2:4] + rgb[0:2]).upper()  # l'ASS écrit les couleurs en BGR


def build_ass(words: list[dict], style: dict | None = None, hook: str = "", watermark: str = "", duration: float = 0,
              hook_full: bool = False, hook_style: dict | None = None,
              size: tuple[int, int] = (OUT_W, OUT_H), outro: str = "") -> str:
    """Tout le texte incrusté : sous-titres, accroche (3 premières secondes, ou tout le clip avec hook_full), filigrane,
    message de fin (outro, au centre pendant les 2,5 dernières secondes, dans le style de l'accroche).

    Style « karaoke » : la ligne reste affichée, le mot prononcé prend la couleur choisie.
    Style « big » : un seul mot à la fois, en gros.
    """
    st = {**DEFAULT_STYLE, **(style or {})}
    pw, ph = size
    k = ph / OUT_H  # formats moins hauts que le 9:16 : marges et tailles réduites d'autant
    fk = max(k, 0.6)
    big = st["preset"] == "big"
    align, margin = POSITIONS[st["position"]]
    margin = round(margin * k)
    font = st["font"]
    highlight = "{\\c&H" + _bgr(st["color"]) + "&}"
    hs = {**DEFAULT_HOOK, **(hook_style or {})}
    h_align, h_margin = HOOK_POSITIONS.get(hs["position"], HOOK_POSITIONS["top"])
    h_margin = round(h_margin * k)
    h_size = round(hs["size"] * fk)
    h_fg, h_bg = _bgr(hs["color"]), _bgr(hs["bg"])
    # Cartouche : BorderStyle 3, la couleur de contour remplit la boîte. Sinon contour classique et ombre.
    h_border = "3,18,0" if hs["box"] else f"1,{max(3, round(h_size / 12))},2"
    normal = "{\\c&HFFFFFF&}"

    header = "\n".join([
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {pw}", f"PlayResY: {ph}", "WrapStyle: 2", "",
        "[V4+ Styles]", STYLE_FORMAT,
        f"Style: Default,{font},{round(st['size'] * (1.4 if big else 1) * fk)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,"
        f"-1,0,0,0,100,100,0,0,1,{st['outline']},2,{align},60,60,{margin},1",
        f"Style: Hook,{hs['font']},{h_size},&H00{h_fg},&H00{h_fg},&H00{h_bg},&H80{h_bg if hs['box'] else '000000'},"
        f"-1,0,0,0,100,100,0,0,{h_border},{h_align},80,80,{h_margin},1",
        # Filigrane : petit, à moitié transparent, en haut à droite.
        f"Style: Mark,{font},40,&H80FFFFFF,&H80FFFFFF,&H80000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,0,9,40,40,60,1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", "",
    ])

    events = []
    if watermark.strip():
        events.append(f"Dialogue: 0,{_ass_time(0)},{_ass_time(duration)},Mark,,0,0,0,,{_ass_escape(watermark.strip())}")
    if hook.strip():
        # \q0 : retour à la ligne automatique, seulement pour l'accroche.
        end = duration if hook_full and duration else min(3, duration) if duration else 3
        events.append(f"Dialogue: 2,{_ass_time(0)},{_ass_time(end)},Hook,,0,0,0,,{{\\q0\\fad(150,300)}}{(_ass_text if hs['upper'] else _ass_escape)(hook.strip())}")
    if outro.strip() and duration:
        # \an5 : centré, au-dessus des sous-titres de la fin.
        start = max(0, duration - 2.5)
        events.append(f"Dialogue: 3,{_ass_time(start)},{_ass_time(duration)},Hook,,0,0,0,,{{\\an5\\q0\\fad(200,0)}}{(_ass_text if hs['upper'] else _ass_escape)(outro.strip())}")
    for line in group_lines(words):
        for i, word in enumerate(line):
            end = line[i + 1]["start"] if i + 1 < len(line) else word["end"]
            if big:
                text = highlight + _ass_text(word["w"])
            else:
                text = " ".join(f"{highlight}{_ass_text(w['w'])}{normal}" if j == i else _ass_text(w["w"]) for j, w in enumerate(line))
            events.append(f"Dialogue: 1,{_ass_time(word['start'])},{_ass_time(end)},Default,,0,0,0,,{text}")
    return header + "\n".join(events) + "\n"


def _srt_time(t: float) -> str:
    ms = max(0, round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def build_srt(words: list[dict]) -> str:
    blocks = []
    for n, line in enumerate(group_lines(words, max_chars=38), 1):
        text = " ".join(w["w"] for w in line)
        blocks.append(f"{n}\n{_srt_time(line[0]['start'])} --> {_srt_time(line[-1]['end'])}\n{text}\n")
    return "\n".join(blocks)


def speech_segments(words: list[dict], max_gap: float = 0.6, max_words: int = 14) -> list[tuple[float, str]]:
    """Phrases à faire dire par la voix de synthèse : (instant de début, texte), coupées aux silences."""
    segments, current = [], []
    for word in words:
        if current and (word["start"] - current[-1]["end"] > max_gap or len(current) >= max_words):
            segments.append(current)
            current = []
        current.append(word)
    if current:
        segments.append(current)
    return [(s[0]["start"], " ".join(w["w"] for w in s)) for s in segments]


def voice_cmd(parts: list[tuple[str, float, float]], duration: float, dst: str) -> list[str]:
    """Assemble la piste voix. parts : (fichier wav, instant de début, durée du wav / place disponible)."""
    cmd, chains = ["ffmpeg", "-y", "-loglevel", "error"], []
    for i, (wav, start, ratio) in enumerate(parts):
        cmd += ["-i", wav]
        # Phrase plus longue que sa place : accélérée (x2 au plus), jamais ralentie.
        chains.append(f"[{i}:a]atempo={min(max(ratio, 1), 2):.3f},adelay={round(start * 1000)}:all=1[s{i}]")
    mix = "".join(f"[s{i}]" for i in range(len(parts))) + f"amix=inputs={len(parts)}:normalize=0,apad[a]"
    return cmd + ["-filter_complex", ";".join(chains + [mix]), "-map", "[a]", "-t", f"{duration:.3f}", "-ar", "48000", dst]


def render_cmd(
    src: Path, dst: Path, start: float, duration: float, size: tuple[int, int], fps: str, edit: dict,
    points: list[tuple[float, float]], *, ass: str | None = None, keep: list[tuple[float, float]] | None = None,
    zooms: list[float] = (), voice: str | None = None, music: str | None = None, stack: str | None = None,
    stack_start: float = 0, source_audio: bool = True, audio: str | None = None,
    points2: list[tuple[float, float]] | None = None, emojis: list[tuple[float, float, str]] = (),
) -> list[str]:
    """Rendu final H.264/AAC, 1080x1920 ou le format choisi (edit["format"]).

    points : centre horizontal du cadre principal au fil du temps (suivi du visage, images clés ou centre).
    ass, voice : noms de fichiers relatifs au dossier d'exécution. voice remplace le son d'origine.
    keep : parties gardées quand on coupe les silences. zooms : instants des zooms.
    stack : vidéo secondaire empilée avec la principale, lue à partir de stack_start. music : fond sonore, baissé quand ça parle.
    audio : son qui remplace celui de la source, calé sur le début du clip (voix isolée).
    points2 : mode duo (podcast), cadre de la personne de droite, affichée en bas ; points sert à celle de gauche, en haut.
    emojis : (début, fin, image PNG) dans le temps du clip rendu, posés au-dessus des sous-titres.
    """
    w, h = size
    W, H = out_size(edit)
    out = sum(b - a for a, b in keep) if keep else duration
    split = edit.get("crop") == "split"
    duo = edit.get("crop") == "duo"
    top_h = even(H * edit.get("ratio", 0.4))
    if duo:
        main_h = even(H / 2)
    elif split:
        main_h = H - top_h  # facecam en haut, jeu en bas
    elif stack:
        main_h = top_h if edit.get("stackPosition") == "bottom" else H - top_h
    else:
        main_h = H
    cw, ch = crop_size(w, h, main_h, W)
    x = crop_x_expr([(0.0, 0.5)] if split else points, w, cw)
    main = f"crop={cw}:{ch}:'{x}':{(h - ch) // 2},scale={W}:{main_h},setsar=1"

    def fill(height: int) -> str:
        """Remplit W x height sans déformer."""
        return f"scale={W}:{height}:force_original_aspect_ratio=increase,crop={W}:{height},setsar=1"

    inputs: list[str] = []
    n = 1  # numéro de la prochaine entrée FFmpeg (0 = la source)
    hidden = []
    zone = edit.get("hide") or {}
    if zone.get("on"):
        hw, hh = max(2, even(zone["w"] * w)), max(2, even(zone["h"] * h))
        hx, hy = min(int(zone["x"] * w), w - hw), min(int(zone["y"] * h), h - hh)
        hidden = ["[0:v]split[h0][h1]", f"[h1]crop={hw}:{hh}:{hx}:{hy},gblur=sigma=30:steps=2[hb]", f"[h0][hb]overlay={hx}:{hy}[src]"]
    if split:
        f = edit.get("facecam") or {"x": 0, "y": 0, "w": 0.3, "h": 0.3}
        fw, fh = max(2, even(f["w"] * w)), max(2, even(f["h"] * h))
        fx, fy = min(int(f["x"] * w), w - fw), min(int(f["y"] * h), h - fh)
        graph = ["[0:v]split[m0][c0]", f"[m0]{main}[main]", f"[c0]crop={fw}:{fh}:{fx}:{fy},{fill(top_h)}[cam]", "[cam][main]vstack[lay]"]
    elif duo:
        x2 = crop_x_expr(points2 or [(0.0, 0.75)], w, cw)
        graph = ["[0:v]split[d0][d1]", f"[d0]{main}[top]", f"[d1]crop={cw}:{ch}:'{x2}':{(h - ch) // 2},scale={W}:{H - main_h},setsar=1[bot]",
                 "[top][bot]vstack[lay]"]
    elif stack:
        inputs += ["-stream_loop", "-1", *(["-ss", f"{stack_start:.2f}"] if stack_start > 0 else []), "-i", stack]  # plus courte que le clip : elle boucle
        order = "[main][sec]" if edit.get("stackPosition") == "bottom" else "[sec][main]"
        graph = [f"[0:v]{main}[main]", f"[{n}:v]{fill(H - main_h)},fps={fps}[sec]", f"{order}vstack=shortest=1[lay]"]
        n += 1
    else:
        graph = [f"[0:v]{main}[lay]"]
    if hidden:
        graph = hidden + [g.replace("[0:v]", "[src]", 1) for g in graph]

    chain = []
    if zooms:
        z = "+".join(f"between(it,{t:g},{t + 0.6:g})" for t in zooms)
        chain.append(f"zoompan=z='1+0.15*({z})':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s={W}x{H}:fps={fps}")
    if keep:
        chain.append(f"select='{select_expr(keep)}',setpts=N/({fps})/TB")
    if ass:
        chain.append(f"ass={ass}")  # après la coupe : les sous-titres sont déjà recalés
    layered = bool(emojis) or bool(edit.get("progressBar"))
    graph.append(f"[lay]{','.join(chain) or 'null'}{'[pre]' if layered else '[v]'}")
    current = "[pre]"
    side = round(260 * min(W, H) / 1080)
    for i, (a, b, png) in enumerate(emojis):
        inputs += ["-loop", "1", "-framerate", fps, "-t", f"{out:.3f}", "-i", png]
        graph += [
            f"[{n}:v]scale={side}:{side},format=rgba,fade=t=in:st={a:g}:d=0.15:alpha=1,fade=t=out:st={max(b - 0.2, a):g}:d=0.2:alpha=1[e{i}]",
            f"{current}[e{i}]overlay=x=(W-w)/2:y=H*0.28-h/2:enable='between(t,{a:g},{b:g})'[o{i}]",
        ]
        current = f"[o{i}]"
        n += 1
    if edit.get("progressBar"):
        graph += [
            f"color=c=0xFFD400:s={W}x16:r={fps}:d={out:.3f}[bar]",
            f"{current}[bar]overlay=x='-W+W*t/{out:.3f}':y=H-16[v]",
        ]
    elif emojis:
        graph.append(f"{current}null[v]")

    base = None
    if voice:
        inputs += ["-i", voice]
        base = f"[{n}:a]anull"
        n += 1
    elif audio or source_audio:
        track = "[0:a]"
        if audio:
            inputs += ["-i", audio]
            track = f"[{n}:a]"
            n += 1
        base = track + (f"aselect='{select_expr(keep)}',asetpts=N/SR/TB" if keep else "anull")
        if edit.get("denoise"):
            base += ",highpass=f=80,afftdn=nf=-25"  # bruit de fond (souffle, ventilateur) atténué
    sound = []
    if music:
        inputs += ["-stream_loop", "-1", "-i", music]  # musique plus courte que le clip : elle boucle
        m = f"[{n}:a]volume={edit.get('musicVolume', 30) / 100:g}"
        if edit.get("musicFade"):
            m += f",afade=t=in:d=1,afade=t=out:st={max(out - 2, 0):.3f}:d=2"
        sound = [f"{m}[mix]"] if base is None else [
            f"{base},asplit[b1][b2]", f"{m}[m]",
            "[m][b2]sidechaincompress=threshold=0.03:ratio=10:attack=20:release=500[d]",
            "[b1][d]amix=inputs=2:duration=first:normalize=0[mix]",
        ]
    elif base:
        sound = [f"{base}[mix]"]
    if sound:
        sound.append("[mix]" + ("loudnorm=I=-14:TP=-1.5:LRA=11" if edit.get("loudnorm") else "anull") + "[a]")

    return [
        "ffmpeg", "-y",
        "-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", str(src),  # -ss avant -i : le clip repart de t=0
        *inputs,
        "-filter_complex", ";".join(graph + sound),
        "-map", "[v]", *(["-map", "[a]", "-c:a", "aac", "-b:a", "160k", "-ar", "48000"] if sound else ["-an"]),
        "-t", f"{out:.3f}",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-progress", "pipe:1", "-nostats", "-loglevel", "error",
        str(dst),
    ]


def thumb_cmd(video: str, dst: str, at: float) -> list[str]:
    """Miniature : une image du clip rendu."""
    return ["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{at:.3f}", "-i", video, "-frames:v", "1", "-q:v", "3", dst]

"""Gabarit HTML des emails, dans la direction artistique du site : fond pastel, carte blanche arrondie, tuile violette, bouton dégradé.

Même rendu que web/lib/mail.ts (email de mot de passe). HTML d'email : tableaux et styles en ligne, sans CSS externe,
et une couleur pleine derrière chaque dégradé pour les clients qui les ignorent (Outlook).
"""

from html import escape

VIOLET = "#5b45e0"  # couleur pleine sous les dégradés
GRADIENT = "linear-gradient(135deg,#7c3aed,#4f46e5 55%,#2563eb)"
FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif"
TONES = {"red": ("#fef2f2", "#ef4444", "#991b1b"), "amber": ("#fffbeb", "#f59e0b", "#92400e"), "violet": ("#f5f3ff", "#7c3aed", "#5b21b6")}


def _button(label: str, url: str) -> str:
    return (f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 4px"><tr>'
            f'<td bgcolor="{VIOLET}" style="border-radius:14px;background:{VIOLET};background-image:{GRADIENT};box-shadow:0 8px 22px -10px rgba(79,70,229,.7)">'
            f'<a href="{escape(url)}" style="display:inline-block;padding:14px 26px;font:600 15px {FONT};color:#ffffff;text-decoration:none;border-radius:14px">'
            f'{escape(label)} &rarr;</a></td></tr></table>')


def _hero(label: str, value: str, sub: str) -> str:
    return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr>'
            f'<td bgcolor="{VIOLET}" style="border-radius:20px;background:{VIOLET};background-image:{GRADIENT};padding:24px 26px;color:#ffffff">'
            f'<div style="font:500 13px {FONT};color:rgba(255,255,255,.78)">{escape(label)}</div>'
            f'<div style="font:700 40px/1.1 {FONT};letter-spacing:-1px;margin-top:6px">{escape(value)}</div>'
            + (f'<div style="font:400 14px {FONT};color:rgba(255,255,255,.8);margin-top:6px">{escape(sub)}</div>' if sub else "")
            + "</td></tr></table>")


def _stats(stats: list[tuple[str, str, str]]) -> str:
    """Tuiles bento, deux par ligne : (valeur, libellé, couleur de la valeur)."""
    rows = []
    for i in range(0, len(stats), 2):
        cells = []
        for value, label, color in stats[i:i + 2]:
            cells.append(f'<td width="50%" valign="top" style="padding:5px"><div style="background:#f6f4ff;border:1px solid #ece8fd;border-radius:16px;padding:16px 18px;min-height:64px">'
                         f'<div style="font:700 28px/1.1 {FONT};letter-spacing:-.5px;color:{color}">{escape(value)}</div>'
                         f'<div style="font:400 13px {FONT};color:#64748b;margin-top:4px">{escape(label)}</div></div></td>')
        if len(cells) == 1:
            cells.append('<td width="50%" style="padding:5px"></td>')
        rows.append("<tr>" + "".join(cells) + "</tr>")
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px">{"".join(rows)}</table>'


def _callout(title: str, text: str, tone: str) -> str:
    bg, bar, ink = TONES.get(tone, TONES["violet"])
    return (f'<div style="background:{bg};border-left:4px solid {bar};border-radius:12px;padding:14px 16px;margin:16px 0 0">'
            f'<div style="font:600 13px {FONT};color:{ink}">{escape(title)}</div>'
            f'<div style="font:400 14px/1.5 {FONT};color:#334155;margin-top:4px">{escape(text)}</div></div>')


def render_email(*, preheader: str, title: str, paragraphs: list[str] = (), hero: tuple[str, str, str] | None = None,
                 stats: list[tuple[str, str, str]] = (), callouts: list[tuple[str, str, str]] = (),
                 button: tuple[str, str] | None = None, footer: str = "") -> str:
    """Email complet. Tous les textes sont échappés ici : on passe du texte brut, jamais du HTML."""
    body = "".join(f'<p style="margin:0 0 12px;font:400 15px/1.6 {FONT};color:#334155">{escape(p)}</p>' for p in paragraphs)
    blocks = (_hero(*hero) if hero else "") + (_stats(list(stats)) if stats else "") + body
    blocks += "".join(_callout(*c) for c in callouts) + (_button(*button) if button else "")
    return f"""<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>{escape(title)}</title></head>
<body style="margin:0;padding:0;background:#f1effb">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f1effb" style="background:#f1effb;background-image:radial-gradient(40rem 24rem at 0% 0%,rgba(196,181,253,.55),transparent 65%),radial-gradient(36rem 24rem at 100% 0%,rgba(147,197,253,.5),transparent 62%)">
<tr><td align="center" style="padding:36px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 6px 18px;font:700 24px {FONT};color:#0f172a;letter-spacing:-.5px">Hook<span style="color:#6d28d9">lip</span></td></tr>
<tr><td style="background:#ffffff;border:1px solid #ebe7fb;border-radius:24px;padding:30px 28px;box-shadow:0 18px 40px -24px rgba(49,46,129,.28)">
<h1 style="margin:0 0 16px;font:700 22px/1.3 {FONT};color:#0f172a;letter-spacing:-.3px">{escape(title)}</h1>
{blocks}
</td></tr>
<tr><td style="padding:18px 8px 0;font:400 12px/1.6 {FONT};color:#94a3b8;text-align:center">{escape(footer)}</td></tr>
</table></td></tr></table></body></html>"""

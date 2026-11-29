import nodemailer from "nodemailer";

export const mailConfigured = () => Boolean(process.env.SMTP_URL);

/** Envoie un email par le serveur SMTP_URL (smtp://utilisateur:motdepasse@hôte:port). Faux si rien n'est configuré.
 * html : version mise en forme (emailHtml) ; text reste la version lue par les clients sans HTML. */
export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<boolean> {
  if (!process.env.SMTP_URL) return false;
  await nodemailer.createTransport(process.env.SMTP_URL).sendMail({ from: process.env.MAIL_FROM || "Hooklip <no-reply@localhost>", to, subject, text, html });
  return true;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const VIOLET = "#5b45e0"; // couleur pleine sous les dégradés (Outlook les ignore)
const GRADIENT = "linear-gradient(135deg,#7c3aed,#4f46e5 55%,#2563eb)";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";

/** Email dans la direction artistique du site. Même gabarit que render_email dans worker/emails.py, réduit à ce dont le site a besoin.
 * Tous les textes sont échappés ici : on passe du texte brut, jamais du HTML. */
export function emailHtml(input: { preheader: string; title: string; paragraphs: string[]; button?: { label: string; url: string }; footer?: string }): string {
  const body = input.paragraphs.map((p) => `<p style="margin:0 0 12px;font:400 15px/1.6 ${FONT};color:#334155">${escape(p)}</p>`).join("");
  const button = input.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px"><tr><td bgcolor="${VIOLET}" style="border-radius:14px;background:${VIOLET};background-image:${GRADIENT};box-shadow:0 8px 22px -10px rgba(79,70,229,.7)"><a href="${escape(input.button.url)}" style="display:inline-block;padding:14px 26px;font:600 15px ${FONT};color:#ffffff;text-decoration:none;border-radius:14px">${escape(input.button.label)} &rarr;</a></td></tr></table>`
    : "";
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escape(input.title)}</title></head>
<body style="margin:0;padding:0;background:#f1effb">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f1effb" style="background:#f1effb;background-image:radial-gradient(40rem 24rem at 0% 0%,rgba(196,181,253,.55),transparent 65%),radial-gradient(36rem 24rem at 100% 0%,rgba(147,197,253,.5),transparent 62%)">
<tr><td align="center" style="padding:36px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 6px 18px;font:700 24px ${FONT};color:#0f172a;letter-spacing:-.5px">Hook<span style="color:#6d28d9">lip</span></td></tr>
<tr><td style="background:#ffffff;border:1px solid #ebe7fb;border-radius:24px;padding:30px 28px;box-shadow:0 18px 40px -24px rgba(49,46,129,.28)">
<h1 style="margin:0 0 16px;font:700 22px/1.3 ${FONT};color:#0f172a;letter-spacing:-.3px">${escape(input.title)}</h1>
${body}${button}
</td></tr>
<tr><td style="padding:18px 8px 0;font:400 12px/1.6 ${FONT};color:#94a3b8;text-align:center">${escape(input.footer ?? "")}</td></tr>
</table></td></tr></table></body></html>`;
}

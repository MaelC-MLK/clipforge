"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

// Tracés d'icônes en trait, sur une grille 24x24.
const ICONS = {
  home: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
  fast: "M13 2 4 14h7l-1 8 9-12h-7z",
  cut: "M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12",
  reco: "M12 3c.5 3.5 5 5.5 5 10.5a5 5 0 01-10 0c0-2.5 1.5-4 2.5-5 .5 1.5 1.5 2.5 2.5 2.5 0-3-.5-5.5 0-8z",
  videos: "M4 5h16v14H4zM10 9.5v5l4.5-2.5z",
  download: "M12 3v12M7 10l5 5 5-5M4 20h16",
  channel: "M5 20a1 1 0 100-2 1 1 0 000 2zM4 11a9 9 0 019 9M4 4a16 16 0 0116 16",
  pilot: "M21 12a9 9 0 11-2.6-6.4L21 8M21 3v5h-5M9 12l2 2 4-4",
  swipe: "M7 4h10v16H7zM3 9l-2 3 2 3M21 9l2 3-2 3M10 12l1.5 1.5L14 11",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  networks: "M8.5 10.5l7-4M8.5 13.5l7 4M6 15a3 3 0 100-6 3 3 0 000 6zM18 8a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 100-6 3 3 0 000 6z",
  stats: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  account: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.5-6 8-6s8 2 8 6",
  menu: "M4 6h16M4 12h16M4 18h16",
};

type Item = { href: string; label: string; hint: string; icon: string; also?: string[] };

// Les sections suivent le travail : faire entrer une vidéo, en tirer des clips, les publier, suivre les résultats.
// Chaque onglet fait une seule chose ; les réglages qu'on fait une fois sont à part, en bas.
const SECTIONS: { title: string; items: Item[] }[] = [
  { title: "", items: [{ href: "/app", label: "Accueil", hint: "Par où commencer", icon: ICONS.home }] },
  {
    title: "Importer",
    items: [
      { href: "/app/importer", label: "Lien ou fichier", hint: "Faire entrer une longue vidéo", icon: ICONS.download },
      { href: "/app/chaines", label: "Chaînes suivies", hint: "Les nouvelles vidéos arrivent seules", icon: ICONS.channel },
      { href: "/app/recommandes", label: "Tendances", hint: "Clips en vogue de tes niches", icon: ICONS.reco },
    ],
  },
  {
    title: "Créer",
    items: [
      { href: "/app/fast", label: "Fast clip", hint: "Une vidéo courte, prête en 3 étapes", icon: ICONS.fast },
      { href: "/app/sources", label: "Mes sources", hint: "Tirer des clips d'une longue vidéo", icon: ICONS.cut },
      { href: "/app/valider", label: "À valider", hint: "Les moments proposés, un par un", icon: ICONS.swipe },
    ],
  },
  {
    title: "Publier",
    items: [
      { href: "/app/videos", label: "Vidéos prêtes", hint: "Tout ce qui peut être publié", icon: ICONS.videos, also: ["/app/clips"] },
      { href: "/app/calendrier", label: "Calendrier", hint: "Publications programmées", icon: ICONS.calendar },
      { href: "/app/pilote", label: "Pilote automatique", hint: "Publier tout seul, à un rythme fixe", icon: ICONS.pilot },
    ],
  },
  { title: "Suivi", items: [{ href: "/app/tableau", label: "Statistiques", hint: "Vues et résultats", icon: ICONS.stats }] },
];
// Réglages, à part : on les fait une fois.
const SETTINGS: Item[] = [
  { href: "/app/reseaux", label: "Réseaux", hint: "Comptes connectés", icon: ICONS.networks },
  { href: "/app/compte", label: "Compte", hint: "Clé, notifications, stockage", icon: ICONS.account },
];
const ALL = [...SECTIONS.flatMap((s) => s.items), ...SETTINGS];
// Barre du bas sur mobile : les onglets les plus utilisés, le reste dans « Menu ».
const MOBILE = ["/app", "/app/valider", "/app/videos", "/app/calendrier"];

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const matches = (item: Item, path: string) =>
  item.href === "/app" ? path === "/app" : [item.href, ...(item.also ?? [])].some((h) => path === h || path.startsWith(`${h}/`));

/** Onglet actif. Au clic, l'onglet visé s'allume tout de suite, sans attendre que la page suivante soit chargée. */
function useActive() {
  const path = usePathname();
  const [clicked, setClicked] = useState<{ href: string; from: string } | null>(null);
  // Le clic ne compte que tant qu'on est encore sur la page de départ : une fois arrivé, le chemin fait foi.
  const target = clicked && clicked.from === path && clicked.href !== path ? clicked.href : null;
  const active = (item: Item) => (target ? item.href === target : matches(item, path));
  const loading = (item: Item) => target === item.href;
  const press = (href: string) => setClicked({ href, from: path });
  return { active, loading, press };
}

function Badge({ count }: { count: number }) {
  return (
    <span className="ml-auto rounded-full bg-red-600 px-1.5 text-xs font-semibold leading-5 text-white" title="Publications en échec">
      {count}
    </span>
  );
}

/** Colonne de gauche, à partir de md. Une pastille de verre glisse d'un onglet à l'autre. */
export function SideNav({ failed }: { failed: number }) {
  const { active, loading, press } = useActive();
  const nav = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const current = ALL.find(active)?.href;

  // Place la pastille sous l'onglet actif. Pas d'état React : on écrit directement le style, à chaque changement d'onglet.
  useLayoutEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>(`[data-href="${current}"]`);
    const p = pill.current;
    if (!p) return;
    if (!el) {
      p.style.opacity = "0";
      return;
    }
    // Premier placement sans animation, sinon la pastille arrive du haut à chaque chargement.
    if (placed.current) p.classList.add("transition-[transform,height]");
    placed.current = true;
    p.style.opacity = "1";
    p.style.height = `${el.offsetHeight}px`;
    p.style.transform = `translateY(${el.offsetTop}px)`;
  }, [current]);

  const link = (item: Item) => {
    const on = active(item);
    return (
      <Link
        key={item.href}
        href={item.href}
        data-href={item.href}
        title={item.hint}
        onClick={() => press(item.href)}
        aria-current={on ? "page" : undefined}
        className={`group relative z-10 flex items-center gap-3 rounded-2xl px-3 py-2 text-sm transition-[color,background-color,transform] duration-200 active:scale-[0.97] motion-reduce:transition-none ${
          on ? "font-medium text-violet-700" : "text-slate-500 hover:bg-slate-900/5 hover:text-slate-900"
        }`}
      >
        <span className={`transition-transform duration-300 ${on ? "scale-110" : "group-hover:translate-x-0.5"}`}>
          <Icon d={item.icon} />
        </span>
        {item.label}
        {loading(item) && <span className="ml-auto h-1.5 w-1.5 animate-ping rounded-full bg-violet-500" aria-hidden="true" />}
        {item.href === "/app/calendrier" && failed > 0 && !loading(item) && <Badge count={failed} />}
      </Link>
    );
  };
  return (
    <nav ref={nav} aria-label="Navigation principale" className="relative flex-1 space-y-4 overflow-y-auto px-3">
      <span
        ref={pill}
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-3 top-0 rounded-2xl bg-white/90 opacity-0 shadow-[0_1px_2px_rgb(15_23_42/0.08),0_6px_16px_-8px_rgb(79_70_229/0.45),inset_0_1px_0_white] duration-300 ease-[cubic-bezier(0.2,0.9,0.3,1.2)] motion-reduce:transition-none"
      >
        <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-gradient-to-b from-violet-500 to-blue-500" />
      </span>
      {SECTIONS.map((s) => (
        <div key={s.title || "home"} className="space-y-0.5">
          {s.title && <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{s.title}</p>}
          {s.items.map(link)}
        </div>
      ))}
      <div className="space-y-0.5 border-t border-slate-900/10 pt-3">{SETTINGS.map(link)}</div>
    </nav>
  );
}

/** Barre du bas sur mobile, avec un menu pour les autres onglets. */
export function MobileNav({ failed }: { failed: number }) {
  const { active, press } = useActive();
  const [open, setOpen] = useState(false);
  const more = ALL.filter((i) => !MOBILE.includes(i.href));
  const moreActive = more.some(active);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <nav
            aria-label="Autres onglets"
            className="absolute inset-x-3 bottom-20 max-h-[calc(100dvh-6.5rem)] space-y-1 overflow-y-auto overscroll-contain rounded-2xl border border-slate-900/10 bg-white/90 backdrop-blur-xl p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {more.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                onClick={() => {
                  press(i.href);
                  setOpen(false);
                }}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition active:scale-[0.98] ${active(i) ? "bg-violet-500/15 text-violet-700" : "text-slate-600"}`}
              >
                <Icon d={i.icon} />
                <span className="flex-1">
                  <span className="block text-sm font-medium">{i.label}</span>
                  <span className="block text-xs text-slate-500">{i.hint}</span>
                </span>
                {i.href === "/app/calendrier" && failed > 0 && <Badge count={failed} />}
              </Link>
            ))}
          </nav>
        </div>
      )}
      <nav aria-label="Navigation principale" className="flex">
        {MOBILE.map((href) => {
          const item = ALL.find((i) => i.href === href)!;
          return (
            <Link
              key={href}
              href={href}
              onClick={() => press(href)}
              aria-current={active(item) ? "page" : undefined}
              className={`flex flex-1 flex-col items-center gap-1 py-2 text-[11px] transition active:scale-90 ${active(item) ? "font-medium text-violet-600" : "text-slate-500"}`}
            >
              {/* Onglet actif : l'icône prend une pastille teintée qui s'élargit. */}
              <span className={`flex items-center justify-center rounded-full py-1 transition-all duration-300 ${active(item) ? "bg-violet-500/15 px-4" : "px-2"}`}>
                <Icon d={item.icon} />
              </span>
              {item.label === "Vidéos prêtes" ? "Vidéos" : item.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className={`relative flex flex-1 flex-col items-center gap-1 py-2 text-[11px] transition active:scale-90 ${open || moreActive ? "font-medium text-violet-600" : "text-slate-500"}`}
        >
          <span className={`flex items-center justify-center rounded-full py-1 transition-all duration-300 ${open || moreActive ? "bg-violet-500/15 px-4" : "px-2"}`}>
            <Icon d={ICONS.menu} />
          </span>
          Menu
          {failed > 0 && <span className="absolute right-1/4 top-1.5 h-2 w-2 rounded-full bg-red-500" />}
        </button>
      </nav>
    </>
  );
}

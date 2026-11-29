import Link from "next/link";
import { isOwner, requireUser } from "@/lib/auth";
import { usesSubscription } from "@/lib/claude";
import { db } from "@/lib/db";
import { youtubeCookiesAlert } from "@/lib/storage";
import { logout } from "../actions";
import { ThemeToggle } from "../theme-toggle";
import { MobileNav, SideNav } from "./nav";

const Logo = ({ className = "" }: { className?: string }) => (
  <Link href="/app" className={`text-xl font-bold ${className}`}>
    Hook<span className="gradient-text">lip</span>
  </Link>
);

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const failed = await db.publication.count({ where: { userId: user.id, status: "failed" } });
  const cookies = isOwner(user) ? await youtubeCookiesAlert() : null;
  return (
    <div className="app-shell min-h-screen md:pl-[17rem]">
      {/* Mobile : logo en haut, onglets en bas. À partir de md : une seule colonne fixe à gauche. */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-white/70 bg-white/70 px-4 py-3 backdrop-blur-xl md:hidden">
        <Logo />
        <ThemeToggle className="ml-auto mr-2 !px-2.5" label={false} />
        <form action={logout}>
          <button className="btn-ghost">Se déconnecter</button>
        </form>
      </header>
      <div className="glass fixed inset-x-3 bottom-3 z-20 md:hidden">
        {/* Fond presque opaque sous le verre : le texte de la page ne doit pas se lire à travers la barre. */}
        <div className="absolute inset-0 -z-10 rounded-3xl bg-white/85 dark:bg-[#12111c]/90" />
        <MobileNav failed={failed} />
      </div>
      {/* Colonne flottante en verre, décollée des bords. */}
      <aside className="glass fixed inset-y-3 left-3 z-20 hidden w-60 flex-col md:flex">
        <Logo className="px-6 py-6" />
        <SideNav failed={failed} />
        <div className="space-y-3 border-t border-slate-900/5 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-600 text-sm font-semibold uppercase text-white">
              {user.email[0]}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={user.email}>
              {user.email}
            </span>
            <ThemeToggle className="!px-2" label={false} />
          </div>
          <form action={logout}>
            <button className="btn-ghost w-full">Se déconnecter</button>
          </form>
        </div>
      </aside>
      {!user.keyEncrypted && !usesSubscription(user) && (
        <p className="mx-4 mt-3 rounded-2xl border border-white/70 bg-violet-100/70 px-4 py-2 text-center text-sm text-violet-800 backdrop-blur md:mx-8">
          Il te manque une clé API Claude pour l&apos;analyse des meilleurs moments et les textes de publication.{" "}
          <Link href="/app/compte#cle" className="font-medium underline">
            L&apos;ajouter
          </Link>
        </p>
      )}
      {cookies && (
        <p role="alert" className="mx-4 mt-3 rounded-2xl border border-amber-300/60 bg-amber-100/70 px-4 py-2 text-center text-sm text-amber-800 backdrop-blur md:mx-8">
          {cookies}{" "}
          <Link href="/app/compte#youtube" className="font-medium underline">
            Ouvrir Compte
          </Link>
        </p>
      )}
      <main className="mx-auto max-w-6xl px-4 pb-28 pt-8 md:px-8 md:pb-10">{children}</main>
    </div>
  );
}

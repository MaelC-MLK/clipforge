import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, signupsOpen } from "@/lib/auth";
import { AuthForm } from "./form";

export default async function LoginPage() {
  if (await getUser()) redirect("/app");
  return (
    <main className="landing flex min-h-screen items-center justify-center px-4 py-16">
      <div className="glass w-full max-w-md p-8">
        <Link href="/" className="text-lg font-bold">
          Hook<span className="gradient-text">lip</span>
        </Link>
        <h1 className="mt-6 text-2xl font-bold">Connexion</h1>
        <p className="mt-1 text-sm text-slate-500">Content de te revoir.</p>
        <AuthForm mode="login" />
        {signupsOpen() && (
          <p className="mt-6 text-sm text-slate-500">
            Pas encore de compte ?{" "}
            <Link href="/inscription" className="font-medium text-violet-600 hover:text-violet-700">
              Créer un compte
            </Link>
          </p>
        )}
        <p className="mt-2 text-sm text-slate-500">
          <Link href="/mot-de-passe-oublie" className="font-medium text-violet-600 hover:text-violet-700">
            Mot de passe oublié ?
          </Link>
        </p>
      </div>
    </main>
  );
}

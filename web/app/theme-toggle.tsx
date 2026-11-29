"use client";

/** Bascule clair / sombre. Pas d'état React : le libellé suit la classe .dark via les variantes CSS, le choix reste dans localStorage. */
export function ThemeToggle({ className = "", label = true }: { className?: string; label?: boolean }) {
  return (
    <button
      type="button"
      title="Basculer entre le mode clair et le mode sombre"
      aria-label="Basculer entre le mode clair et le mode sombre"
      className={`btn-ghost ${className}`}
      onClick={() => {
        const dark = document.documentElement.classList.toggle("dark");
        try {
          localStorage.setItem("theme", dark ? "dark" : "light");
        } catch {} // navigation privée stricte : le choix ne sera juste pas retenu
      }}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4 dark:hidden" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
      </svg>
      <svg viewBox="0 0 24 24" className="hidden h-4 w-4 dark:block" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 100-10 5 5 0 000 10z" />
      </svg>
      {label && (
        <>
          <span className="dark:hidden">Mode sombre</span>
          <span className="hidden dark:inline">Mode clair</span>
        </>
      )}
    </button>
  );
}

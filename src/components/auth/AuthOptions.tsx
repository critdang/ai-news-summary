"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/LanguageProvider";

export function AuthOptions({ active }: { active: "sign-in" | "sign-up" }) {
  const { t } = useLanguage();
  return (
    <nav aria-label={t("Account options")} className="mb-5 grid grid-cols-2 rounded-xl border border-border bg-muted/50 p-1">
      <Link
        href="/login"
        aria-current={active === "sign-in" ? "page" : undefined}
        className={cn(
          "rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors",
          active === "sign-in" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {t("Sign in")}
      </Link>
      <Link
        href="/register"
        aria-current={active === "sign-up" ? "page" : undefined}
        className={cn(
          "rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors",
          active === "sign-up" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {t("Sign up")}
      </Link>
    </nav>
  );
}

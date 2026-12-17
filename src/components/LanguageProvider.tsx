"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { isSystemLanguage, translate, type SystemLanguage } from "@/lib/i18n";

type LanguageContextValue = {
  language: SystemLanguage;
  setLanguage: (language: SystemLanguage) => void;
  t: (message: string) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [language, setLanguageState] = useState<SystemLanguage>("en");
  const setLanguage = useCallback((nextLanguage: SystemLanguage) => {
    setLanguageState(nextLanguage);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("fastnews-system-language", nextLanguage);
    }
  }, []);

  useEffect(() => {
    if (status !== "authenticated") {
      if (status === "unauthenticated") setLanguage("en");
      return;
    }

    const controller = new AbortController();
    void fetch("/api/preferences/system-language", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load the system language preference");
        const body = await response.json() as { data?: { systemLanguage?: unknown } };
        if (!isSystemLanguage(body.data?.systemLanguage)) {
          throw new Error("The system language preference returned an unsupported language");
        }
        setLanguage(body.data.systemLanguage);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error("Failed to load system language:", error);
        }
      });

    return () => controller.abort();
  }, [status]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useCallback((message: string) => translate(language, message), [language]);
  const value = useMemo(() => ({ language, setLanguage, t }), [language, t]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used within a LanguageProvider");
  return context;
}

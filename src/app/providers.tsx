"use client";

import { Toaster } from "sonner";
import { SessionProvider } from "next-auth/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LanguageProvider } from "@/components/LanguageProvider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <LanguageProvider>
        <TooltipProvider delay={300}>
          {children}
          <Toaster
            position="bottom-right"
            richColors
            closeButton
            toastOptions={{
              className: "!bg-card !text-card-foreground !border-border",
            }}
          />
        </TooltipProvider>
      </LanguageProvider>
    </SessionProvider>
  );
}

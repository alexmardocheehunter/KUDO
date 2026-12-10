"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TURNSTILE_SITE_KEY } from "@/lib/api/auth";
import { useTheme } from "@/lib/ui/theme";

/**
 * Widget Cloudflare Turnstile (anti-robots) affiché avant la création du compte anonyme.
 * Monté uniquement si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` est défini (voir `TURNSTILE_SITE_KEY`) : sans clé (dev, mode simulé),
 * aucun widget, aucun script, aucun jeton. Le jeton est à usage unique : le parent le transmet à
 * `signInAnonymously({ options: { captchaToken } })` puis incrémente `resetKey` si la création échoue.
 * Le script de Cloudflare n'est chargé qu'ici (CSP : challenges.cloudflare.com).
 */

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile indisponible")));
    s.onerror = () => {
      s.remove();
      reject(new Error("script turnstile bloqué"));
    };
    document.head.appendChild(s);
  }).catch((e) => {
    scriptPromise = null; // permet « Réessayer »
    throw e;
  });
  return scriptPromise;
}

type Phase = "loading" | "checking" | "ok" | "error";

export function TurnstileWidget({ onToken, resetKey = 0 }: { onToken: (token: string | null) => void; resetKey?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  const [phase, setPhase] = useState<Phase>("loading");
  const [attempt, setAttempt] = useState(0);
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  });

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !box.current) return;
    let alive = true;
    let widgetId: string | null = null;
    const el = box.current;
    loadTurnstile().then(
      (api) => {
        if (!alive) return;
        setPhase("checking");
        widgetId = api.render(el, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: resolved,
          language: "fr",
          appearance: "interaction-only",
          callback: (token: string) => {
            setPhase("ok");
            onTokenRef.current(token);
          },
          "expired-callback": () => {
            setPhase("checking");
            onTokenRef.current(null);
          },
          "error-callback": () => {
            setPhase("error");
            onTokenRef.current(null);
          },
        });
      },
      () => {
        if (!alive) return;
        setPhase("error");
        onTokenRef.current(null);
      },
    );
    return () => {
      alive = false;
      onTokenRef.current(null);
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
    // `resetKey` et `attempt` relancent un widget neuf (jeton à usage unique) ; le thème est relu à ce moment-là.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, resetKey]);

  if (!TURNSTILE_SITE_KEY) return null;

  return (
    <div>
      <div ref={box} className="flex min-h-0 justify-center empty:hidden" />
      <p
        role={phase === "error" ? "alert" : "status"}
        aria-live="polite"
        className={`mt-1 flex min-h-6 items-center gap-2 px-1 text-[14px] ${phase === "error" ? "text-danger" : "text-muted"}`}
      >
        {phase === "ok" && "Vérification de sécurité terminée."}
        {(phase === "loading" || phase === "checking") && "Vérification de sécurité en cours…"}
        {phase === "error" && "La vérification de sécurité n'a pas pu se faire (réseau ou bloqueur de contenu)."}
      </p>
      {phase === "error" && (
        <div className="mt-2">
          <Button
            variant="secondary"
            size="sm"
            icon="refresh"
            onClick={() => {
              setPhase("loading");
              setAttempt((a) => a + 1);
            }}
          >
            Relancer la vérification
          </Button>
        </div>
      )}
    </div>
  );
}

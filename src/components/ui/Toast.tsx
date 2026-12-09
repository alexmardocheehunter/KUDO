"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

interface ToastItem {
  id: number;
  message: string;
  tone: "info" | "flame";
}

type ShowToast = (message: string, tone?: ToastItem["tone"]) => void;

const ToastContext = createContext<ShowToast>(() => {});

export function useToast(): ShowToast {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const show = useCallback<ShowToast>((message, tone = "info") => {
    const id = nextId.current++;
    setItems((cur) => [...cur.slice(-2), { id, message, tone }]);
    setTimeout(() => setItems((cur) => cur.filter((t) => t.id !== id)), 3600);
  }, []);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* En bas, au-dessus de la barre d'onglets ET de la rangée Mélanger/Passer : ne recouvre ni l'en-tête ni la question. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(144px+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className="a-rise fl-card flex max-w-[440px] items-center gap-2 rounded-full px-4 py-2.5 text-[15px] text-fg shadow-lg"
            style={{ background: "var(--surface)" }}
          >
            {t.tone === "flame" && (
              // Flamme en ligne (et non <Icon>) : ce composant est dans le layout racine, on y évite la bibliothèque d'icônes.
              <svg width="18" height="18" viewBox="0 0 32 32" fill="currentColor" className="text-flame" aria-hidden="true">
                <path d="M16.6 2.2c.5 4.1 2.7 6.9 5.2 9.5 2.4 2.5 4.4 5 4.4 8.6 0 5.6-4.3 9.7-10.2 9.7S5.8 25.9 5.8 20.4c0-2.7 1.1-4.9 2.6-6.6.4 1.7 1.5 3 3.1 3.4-.9-3.5-.1-7.3 2.2-10.6 1.1-1.6 2.1-3 2.9-4.4z" />
              </svg>
            )}
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

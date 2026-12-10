"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { KudoMark } from "./Brand";

interface ToastItem {
  id: number;
  message: string;
  tone: "info" | "flame";
  /** Sortie en cours (300 ms) avant le retrait. */
  out?: boolean;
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
    setTimeout(() => setItems((cur) => cur.map((t) => (t.id === id ? { ...t, out: true } : t))), 3300);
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
          // Notification de la marque : bulle chocolat qui glisse depuis le bas avec un léger rebond (450 ms), sortie en 300 ms.
          <div
            key={t.id}
            className={`a-toast${t.out ? " out" : ""} flex max-w-[440px] items-center gap-3.5 rounded-[16px] bg-[var(--choc-800)] px-[18px] py-3.5 text-[15px] text-white`}
            style={{ boxShadow: "var(--shadow-pop)" }}
          >
            {t.tone === "flame" && <KudoMark size={26} ink="#ffffff" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

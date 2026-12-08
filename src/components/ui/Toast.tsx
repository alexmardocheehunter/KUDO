"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";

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
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-[calc(12px+env(safe-area-inset-top))] z-[60] flex flex-col items-center gap-2 px-4"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className="a-rise fl-card pointer-events-auto flex max-w-[440px] items-center gap-2 rounded-full px-4 py-2.5 text-[15px] text-fg shadow-lg"
            style={{ background: "var(--surface)" }}
          >
            {t.tone === "flame" && <Icon name="flame" size={18} filled className="text-flame" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

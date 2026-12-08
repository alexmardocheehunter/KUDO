"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Fenêtre plein écran (ou feuille du bas) basée sur l'élément natif <dialog> :
 * focus piégé, Échap, rôle `dialog` + `aria-modal` gérés par le navigateur.
 * Le contenu n'est monté que lorsque la fenêtre est ouverte.
 */
export function Sheet({
  open,
  onClose,
  children,
  variant = "full",
  label,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  variant?: "full" | "bottom";
  /** Nom accessible de la fenêtre. */
  label: string;
  dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      document.documentElement.style.overflow = "hidden";
    }
    if (!open && el.open) el.close();
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`fl-sheet ${variant === "bottom" ? "fl-sheet-bottom" : ""}`}
      onCancel={(e) => {
        if (!dismissible) e.preventDefault();
      }}
      onClose={onClose}
      onClick={(e) => {
        // Clic sur le fond (hors contenu) d'une feuille du bas
        if (dismissible && variant === "bottom" && e.target === ref.current) onClose();
      }}
    >
      {open ? children : null}
    </dialog>
  );
}

/** Corps standard d'une fenêtre plein écran : zone défilante + zone d'actions collée en bas (au pouce). */
export function SheetBody({
  children,
  actions,
  className = "",
}: {
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className="mx-auto flex h-full w-full max-w-[480px] flex-col">
      <div className={`flex-1 overflow-y-auto overscroll-contain px-5 pt-6 ${className}`}>{children}</div>
      {actions && (
        <div className="shrink-0 space-y-2 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{actions}</div>
      )}
    </div>
  );
}

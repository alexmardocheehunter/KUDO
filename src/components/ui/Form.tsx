"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Icon } from "./Icon";

/* ───────── Sélecteur segmenté (6 h / 24 h / 7 j) ───────── */

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  className = "",
  size = "md",
}: {
  options: Array<{ value: T; label: ReactNode; ariaLabel?: string }>;
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
  size?: "md" | "sm";
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`inline-flex max-w-full rounded-full border border-line bg-transparent p-1 ${className}`}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={o.ariaLabel}
            onClick={() => onChange(o.value)}
            className={`flex-1 rounded-full px-4 font-medium whitespace-nowrap transition-colors duration-150 ${
              size === "md" ? "h-11 min-w-11 text-[15px]" : "h-11 text-[13px]"
            } ${active ? "fl-accent-edge bg-accent text-on-accent" : "text-muted hover:text-fg"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ───────── Interrupteur ───────── */

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors duration-200 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] disabled:opacity-50 ${
        checked ? "fl-accent-edge border-transparent bg-accent" : "border-line-strong bg-track"
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-1 size-6 rounded-full transition-transform duration-200 ${
          checked ? "translate-x-6 bg-on-accent" : "translate-x-0 bg-muted"
        }`}
      />
    </button>
  );
}

/* ───────── Case à cocher (style capture : carré jaune + coche) ───────── */

export function Checkbox({
  checked,
  onChange,
  children,
  error,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
        aria-invalid={error || undefined}
      />
      <span
        aria-hidden="true"
        className={`flex size-7 shrink-0 items-center justify-center rounded-lg border transition-colors peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)] ${
          checked ? "fl-accent-edge border-transparent bg-accent text-on-accent" : error ? "border-danger bg-transparent" : "border-line-strong bg-transparent"
        }`}
      >
        {checked && <Icon name="check" size={18} strokeWidth={2.6} />}
      </span>
      <span className="text-[16px] leading-snug text-fg">{children}</span>
    </label>
  );
}

/* ───────── Champ texte en pilule ───────── */

export function TextField({
  label,
  hint,
  error,
  className = "",
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="fl-label mb-2 block">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`h-12 w-full rounded-full border bg-transparent px-5 text-[17px] text-fg outline-none transition-colors placeholder:text-muted focus-visible:border-[var(--focus)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] ${
          error ? "border-danger" : "border-line"
        }`}
        {...rest}
      />
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-2 px-2 text-[14px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-2 px-2 text-[14px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/* ───────── Choix garçon / fille (grands boutons) ───────── */

export function ChoiceCards<T extends string>({
  options,
  value,
  onChange,
  label,
  error,
}: {
  options: Array<{ value: T; label: string }>;
  value: T | null;
  onChange: (v: T) => void;
  label: string;
  error?: string;
}) {
  return (
    <fieldset>
      <legend className="fl-label mb-2">{label}</legend>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-3">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.value)}
              className={`h-12 rounded-full border text-[17px] font-medium transition-[background-color,transform] duration-150 active:scale-[0.98] ${
                active ? "fl-accent-edge border-transparent bg-accent text-on-accent" : "border-line text-fg hover:bg-surface"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-2 px-2 text-[14px] text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

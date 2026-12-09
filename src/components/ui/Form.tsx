"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Icon } from "./Icon";

/* ───────── Sélecteur segmenté (7 j / 28 j / 90 j) ───────── */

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
      className={`inline-flex max-w-full rounded-full border border-line bg-surface p-[3px] ${className}`}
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
            className={`flex-1 rounded-full px-4 whitespace-nowrap transition-colors duration-[180ms] ${
              size === "md" ? "h-11 min-w-11 text-[15px]" : "h-11 text-[13px]"
            } ${active ? "bg-ink text-on-ink" : "text-muted hover:text-fg"}`}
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
      className={`fl-switch relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors duration-[320ms] before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] disabled:opacity-50 ${
        checked ? "border-transparent bg-acc" : "border-line-strong bg-track"
      }`}
    />
  );
}

/* ───────── Case à cocher (carré arrondi, coche blanche sur l'accent du thème) ───────── */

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
        className={`flex size-7 shrink-0 items-center justify-center rounded-[8px] border transition-colors duration-[180ms] peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)] ${
          checked ? "border-transparent bg-acc text-white" : error ? "border-danger bg-card" : "border-line-strong bg-card"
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
      <label htmlFor={id} className="mb-2 block text-[15px] text-fg-strong">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`h-[52px] w-full rounded-[var(--r)] border bg-card px-4 text-[17px] text-fg outline-none transition-[border-color,box-shadow] duration-[180ms] placeholder:text-muted/70 focus-visible:border-acc focus-visible:shadow-[0_0_0_4px_rgb(var(--acc-rgb)/0.18)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] ${
          error ? "border-danger" : "border-faint"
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

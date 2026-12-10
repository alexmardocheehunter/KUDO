import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** primary = chocolat (avancer) ; vote = accent du thème (voter) ; secondary = ligne ; ghost = discret ; danger = ligne rouge. */
type Variant = "primary" | "vote" | "secondary" | "ghost" | "danger";
type Size = "lg" | "md" | "sm";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-ink text-on-ink border border-transparent hover:shadow-[0_8px_24px_rgb(74_44_33/0.22)]",
  vote: "bg-acc text-white border border-transparent hover:shadow-[0_8px_24px_rgb(var(--acc-rgb)/0.38)]",
  secondary: "bg-transparent text-fg border border-line hover:border-muted",
  ghost: "bg-transparent text-muted border border-transparent hover:text-fg",
  danger: "bg-transparent text-danger border border-line hover:border-danger",
};

/** Hauteurs : lg/md ≥ 44 px (cible tactile des actions principales), sm = actions secondaires denses. */
const SIZES: Record<Size, string> = {
  lg: "h-[52px] px-6 text-[17px]",
  md: "h-11 px-5 text-[16px]",
  // 36 px visibles, zone tactile portée à 44 px par le pseudo-élément (cible ≥ 44 px sans alourdir l'interface).
  sm: "relative h-9 px-4 text-[14px] before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
};

interface CommonProps {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  iconNode?: ReactNode;
  fullWidth?: boolean;
  loading?: boolean;
  className?: string;
  children: ReactNode;
}

export type ButtonProps = CommonProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof CommonProps> & {
    href?: undefined;
  };

export type LinkButtonProps = CommonProps & {
  href: string;
  external?: boolean;
  onClick?: () => void;
  target?: string;
  rel?: string;
  download?: string;
  "aria-label"?: string;
};

function classes({ variant = "secondary", size = "md", fullWidth, className = "" }: CommonProps) {
  return [
    "inline-flex select-none items-center justify-center gap-2.5 rounded-[var(--r)] whitespace-nowrap",
    "transition-[transform,background-color,box-shadow,opacity] duration-[180ms] ease-[var(--ease)] active:scale-[0.97]",
    // Désactivé : surface crème, texte atténué, contour (jamais un simple voile d'opacité).
    "disabled:cursor-not-allowed disabled:border-line disabled:bg-surface disabled:text-faint disabled:shadow-none disabled:active:scale-100",
    VARIANTS[variant],
    SIZES[size],
    fullWidth ? "w-full" : "",
    className,
  ].join(" ");
}

function Inner({ icon, iconNode, loading, children, size }: CommonProps) {
  return (
    <>
      {loading ? (
        <span
          aria-hidden="true"
          className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : iconNode ? (
        iconNode
      ) : icon ? (
        <Icon name={icon} size={size === "sm" ? 18 : 22} className="shrink-0" />
      ) : null}
      {children}
    </>
  );
}

export function Button(props: ButtonProps | LinkButtonProps) {
  if ("href" in props && props.href !== undefined) {
    const { href, external, onClick, target, rel, download, ...rest } = props;
    const cls = classes(rest);
    const aria = rest["aria-label"];
    if (external || download || /^(https?:|mailto:|tel:|intent:)/.test(href)) {
      return (
        <a href={href} className={cls} onClick={onClick} target={target} rel={rel ?? "noopener noreferrer"} download={download} aria-label={aria}>
          <Inner {...rest} />
        </a>
      );
    }
    return (
      <Link href={href} className={cls} onClick={onClick} aria-label={aria}>
        <Inner {...rest} />
      </Link>
    );
  }
  const { variant, size, icon, iconNode, fullWidth, loading, className, children, disabled, type = "button", ...rest } =
    props as ButtonProps;
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes({ variant, size, fullWidth, className, children })}
      {...rest}
    >
      <Inner icon={icon} iconNode={iconNode} loading={loading} size={size}>
        {children}
      </Inner>
    </button>
  );
}

/** Bouton rond à icône seule (fermer, options…). Cible tactile 44 px. */
export function IconButton({
  icon,
  label,
  onClick,
  className = "",
  size = 22,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  className?: string;
  size?: number;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`inline-flex size-11 items-center justify-center rounded-full text-muted transition-colors hover:text-fg active:scale-95 ${className}`}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

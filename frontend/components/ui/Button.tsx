import Link from "next/link";
import type { ReactNode } from "react";

type ButtonProps = {
  variant?: "ghost" | "solid";
  size?: "hero" | "s";
  small?: boolean;
  full?: boolean;
  href?: string;
  external?: boolean;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
  children: ReactNode;
};

export function Button({
  variant = "ghost",
  size = "s",
  small = false,
  full = false,
  href,
  external = false,
  type = "button",
  disabled = false,
  onClick,
  className = "",
  children,
}: ButtonProps) {
  const classes = [
    "btn",
    variant,
    size === "s" ? "btn--s" : "",
    small ? "btn--sm" : "",
    full ? "btn--full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (href) {
    if (external) {
      return (
        <a
          href={href}
          className={classes}
          target="_blank"
          rel="noopener noreferrer"
        >
          {children}
        </a>
      );
    }
    if (href.startsWith("#")) {
      return (
        <a href={href} className={classes}>
          {children}
        </a>
      );
    }
    return (
      <Link href={href} className={classes}>
        {children}
      </Link>
    );
  }

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

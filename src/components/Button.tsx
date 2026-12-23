import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link, type LinkProps } from "react-router";

type Variant = "primary" | "outline" | "quiet";

const BASE =
  "inline-flex min-h-11 items-center justify-center rounded px-4 font-semibold disabled:cursor-not-allowed";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-action text-paper hover:bg-action-dark disabled:bg-muted",
  outline: "border-[1.5px] border-ink bg-paper text-ink hover:bg-field disabled:border-muted disabled:text-muted",
  quiet: "text-ink underline underline-offset-2 hover:text-action",
};

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}

/** Goes to an outlet's site, in a new tab. */
export function ButtonAnchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${BASE} ${VARIANTS.primary}`}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: LinkProps & { variant?: Variant; className?: string }) {
  return <Link className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}

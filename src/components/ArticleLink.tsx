import type { ReactNode } from "react";

/** A link to an outlet's own article, set in the outlet typeface. */
export default function ArticleLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-outlet underline decoration-1 underline-offset-3 hover:text-action"
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

import type { ReactNode } from "react";
import { usePageTitle } from "../hooks/usePageTitle";

/** Standard page body: browser title, heading and column width. */
export default function Page({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children?: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="max-w-[26em] text-[28px] leading-[1.1] font-bold tracking-tight wrap-break-word sm:text-[40px]">
        {title}
      </h1>
      {intro && <div className="mt-3 max-w-[70ch] text-[17px] text-muted">{intro}</div>}
      <div className="mt-7">{children}</div>
    </div>
  );
}

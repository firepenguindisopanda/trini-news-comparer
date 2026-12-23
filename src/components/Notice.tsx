import type { ReactNode } from "react";

/** A message with a way forward. Use role="alert" for errors that interrupt. */
export default function Notice({
  title,
  children,
  actions,
  role,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <div role={role} className="rounded-md border-[1.5px] border-line p-5 sm:p-6">
      <h2 className="text-xl leading-tight font-bold">{title}</h2>
      {children && <div className="mt-2 max-w-[60ch]">{children}</div>}
      {actions && <div className="mt-4 flex flex-wrap gap-2.5">{actions}</div>}
    </div>
  );
}

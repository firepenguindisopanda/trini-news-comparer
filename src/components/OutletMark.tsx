import { findOutlet } from "../lib/outlets";

/** Decorative: always show the outlet's name next to it, in text. */
export function OutletMark({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-7 flex-none items-center justify-center rounded-[3px] bg-ink text-xs font-bold text-paper"
    >
      {findOutlet(name).code}
    </span>
  );
}

export function OutletName({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold">
      <OutletMark name={name} />
      {name}
    </span>
  );
}

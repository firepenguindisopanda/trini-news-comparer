import type { Headlines } from "../lib/api";
import { formatDate, listWords } from "../lib/format";

export default function SourceStatus({ headlines: { checkedAt, outlets } }: { headlines: Headlines }) {
  const loaded = outlets.expected - outlets.notLoaded.length;
  return (
    <p className="mb-4 text-[15px] text-muted">
      {loaded} of {outlets.expected} outlets loaded, {formatDate(checkedAt)}.
      {outlets.notLoaded.length > 0 && (
        <strong className="text-ink"> {listWords(outlets.notLoaded)} couldn't be reached.</strong>
      )}
    </p>
  );
}

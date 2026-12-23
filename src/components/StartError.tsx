import { Link } from "react-router";
import type { ApiError } from "../lib/api";

/** Why a comparison didn't start. Always rendered, so screen readers notice when it fills. */
export default function StartError({ error, id }: { error: ApiError | null; id?: string }) {
  return (
    <p id={id} role="alert" className="order-last w-full font-semibold text-action empty:hidden">
      {error?.message}
      {error?.offerHeadlines && (
        <>
          {" "}
          <Link to="/headlines" className="text-ink underline hover:text-action">
            Browse headlines
          </Link>
        </>
      )}
    </p>
  );
}

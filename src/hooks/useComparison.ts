import { useEffect, useState } from "react";
import { followComparison, type ComparisonState } from "../lib/followComparison";

export function useComparison(id: string): ComparisonState {
  const [state, setState] = useState<ComparisonState>({ status: "loading" });

  useEffect(() => {
    setState({ status: "loading" });
    return followComparison(id, setState);
  }, [id]);

  return state;
}

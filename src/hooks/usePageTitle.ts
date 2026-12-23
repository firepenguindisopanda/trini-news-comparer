import { useEffect } from "react";

const SITE = "Trinidad News Comparer";

export function usePageTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} - ${SITE}` : SITE;
  }, [title]);
}

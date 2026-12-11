import { RefObject, useEffect, useRef } from "react";

/**
 * Moves focus to a page heading when its route changes so assistive
 * technology announces the newly rendered page context.
 *
 * Pass `enabled` false while something else owns focus across route changes,
 * such as a guided tour. Turning it back on does not move focus by itself;
 * only the next route change does.
 */
export const useRouteHeadingFocus = (
  routeKey: string,
  enabled = true
): RefObject<HTMLHeadingElement> => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const enabledRef = useRef(enabled);

  enabledRef.current = enabled;

  useEffect(() => {
    if (enabledRef.current) headingRef.current?.focus();
  }, [routeKey]);

  return headingRef;
};

import { RefObject, useEffect, useRef } from "react";

/**
 * Moves focus to a page heading when its route changes so assistive
 * technology announces the newly rendered page context.
 *
 * Pass `enabled` false while something else owns focus across route changes,
 * such as a guided tour. Turning it back on does not move focus by itself;
 * only the next route change does.
 *
 * Pass `ready` false while the route heading is not rendered yet. A route is
 * focused only the first time it becomes ready; later refetches on the same
 * route do not steal focus.
 */
export const useRouteHeadingFocus = (
  routeKey: string,
  enabled = true,
  ready = true
): RefObject<HTMLHeadingElement> => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const enabledRef = useRef(enabled);
  const focusedRouteRef = useRef<string | null>(null);

  enabledRef.current = enabled;

  useEffect(() => {
    if (!ready || !enabledRef.current || focusedRouteRef.current === routeKey) return;

    const heading = headingRef.current;

    if (heading) {
      heading.focus();
      focusedRouteRef.current = routeKey;
    }
  }, [ready, routeKey]);

  return headingRef;
};

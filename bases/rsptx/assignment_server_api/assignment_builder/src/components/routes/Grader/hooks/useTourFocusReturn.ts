import { RefObject, useEffect, useRef } from "react";

/** The route the tour returns to when it closes; see `useGraderTour`. */
const TOUR_END_PATH = "/grader";

/**
 * Hands focus back to the Take tour button when the grader tour closes.
 *
 * Closing the tour removes the popover that held focus and may navigate back
 * to the assignments page, where the page heading takes focus. Call this from
 * the component that renders the page section: a parent's effects run after
 * its children's, so focus lands on the button once the route has settled,
 * whichever render that happens in.
 */
export const useTourFocusReturn = (
  isDemo: boolean,
  pathname: string,
  buttonRef: RefObject<HTMLElement>
) => {
  const wasDemo = useRef(isDemo);
  const pending = useRef(false);

  useEffect(() => {
    if (wasDemo.current && !isDemo) pending.current = true;
    wasDemo.current = isDemo;

    if (pending.current && !isDemo && pathname === TOUR_END_PATH) {
      pending.current = false;
      buttonRef.current?.focus();
    }
  }, [buttonRef, isDemo, pathname]);
};

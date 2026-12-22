import { useEffect, useState } from "react";

/**
 * How long typing must pause before a search's result count is announced.
 * Screen readers drop a polite announcement when the echo of the next key
 * interrupts it.
 */
export const SEARCH_ANNOUNCEMENT_DELAY = 1000;

/**
 * The message for a live region to announce, once the search input has
 * stopped changing. The count often stops changing before the typing does,
 * so the wait starts over with every change to the input as well.
 */
export const useSearchAnnouncement = (message: string, input: string) => {
  const [announced, setAnnounced] = useState(message);

  useEffect(() => {
    const timer = window.setTimeout(() => setAnnounced(message), SEARCH_ANNOUNCEMENT_DELAY);

    return () => window.clearTimeout(timer);
  }, [message, input]);

  return announced;
};

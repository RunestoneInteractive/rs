/* Screen-reader announcement of how many items a search box or filter
   matches.  Used by the library page (book/index.html) and Create Course
   (admin/instructor/create_course.html).

   The page needs an empty element with role="status" (usually also
   class="visually-hidden") in the HTML at load time: some screen readers
   ignore a live region that is added later.  Pass its id.  The returned
   function waits until typing pauses before it changes the message, so
   each keystroke doesn't queue its own announcement.

       const announceMatches = createMatchAnnouncer("search_status");
       announceMatches(query !== "", matchCount);
*/
function createMatchAnnouncer(statusId, noun = "book", pluralNoun = noun + "s") {
    let timer = null;
    return function announceMatches(searching, count) {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const status = document.getElementById(statusId);
            if (!status) {
                return;
            }
            if (!searching) {
                status.textContent = "";
            } else if (count === 0) {
                status.textContent = `No ${pluralNoun} match.`;
            } else if (count === 1) {
                status.textContent = `1 ${noun} matches.`;
            } else {
                status.textContent = `${count} ${pluralNoun} match.`;
            }
        }, 500);
    };
}

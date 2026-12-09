/**
 * Turns off the shuffling a question asks its component for, so the grader's
 * preview always shows the choices in the order the author wrote them.
 *
 * A student's answer is stored against that order, not the shuffled order the
 * student saw, and the attempt summaries name choices by it ("Option D"). A
 * preview that shuffled anew each time it rendered would contradict both, and
 * would put the same choice in a different place for each student.
 *
 * Matching and Parsons problems always shuffle; their components offer no
 * switch to turn off.
 */
export const turnOffShuffling = (root: ParentNode): void => {
  root
    .querySelectorAll("[data-component='multiplechoice'][data-random]")
    .forEach((question) => question.removeAttribute("data-random"));

  // Drag and drop shuffles unless told "no".
  root
    .querySelectorAll("[data-component='dragndrop']")
    .forEach((question) => question.setAttribute("data-random", "no"));

  root
    .querySelectorAll("[data-component='hparsons'] textarea[data-randomize]")
    .forEach((source) => source.removeAttribute("data-randomize"));
};

import { turnOffShuffling } from "../turnOffShuffling";

const prepare = (html: string) => {
  const root = document.createElement("div");

  root.innerHTML = html;
  turnOffShuffling(root);
  return root;
};

describe("turnOffShuffling", () => {
  it("removes the multiple choice shuffle switch", () => {
    const root = prepare('<ul data-component="multiplechoice" data-random id="q1"></ul>');

    expect(root.querySelector("#q1")).not.toHaveAttribute("data-random");
  });

  it("tells drag and drop not to shuffle, which it otherwise does", () => {
    const root = prepare('<ul data-component="dragndrop" id="q1"></ul>');

    expect(root.querySelector("#q1")).toHaveAttribute("data-random", "no");
  });

  it("removes the horizontal Parsons shuffle switch", () => {
    const root = prepare(
      '<div data-component="hparsons" id="q1"><textarea data-randomize></textarea></div>'
    );

    expect(root.querySelector("textarea")).not.toHaveAttribute("data-randomize");
  });

  it("leaves the attribute alone on anything else", () => {
    const root = prepare('<div data-component="fillintheblank" data-random id="q1"></div>');

    expect(root.querySelector("#q1")).toHaveAttribute("data-random");
  });
});

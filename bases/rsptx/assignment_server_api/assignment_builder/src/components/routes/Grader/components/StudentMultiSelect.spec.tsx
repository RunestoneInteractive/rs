import userEvent from "@testing-library/user-event";

import { renderWithMantine, screen, within } from "@/test/renderWithMantine";

import { StudentMultiSelect } from "./StudentMultiSelect";

vi.mock("@store/grader/grader.logic.api", () => ({
  useGetCourseRosterQuery: () => ({
    data: [
      { username: "alice", first_name: "Alice", last_name: "Adams" },
      { username: "bob", first_name: "Bob", last_name: "Brown" }
    ],
    isLoading: false,
    isError: false
  })
}));

const renderSelect = () =>
  renderWithMantine(<StudentMultiSelect selected={[]} onChange={vi.fn()} label="Students" />);

describe("StudentMultiSelect", () => {
  it("names the checkboxes as a group with its label", () => {
    renderSelect();
    const group = screen.getByRole("group", { name: "Students" });

    expect(within(group).getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getByRole("textbox", { name: "Students" })).toBeInTheDocument();
  });

  it("shows an error under the list, announced and describing the group", () => {
    renderWithMantine(
      <StudentMultiSelect
        selected={[]}
        onChange={vi.fn()}
        label="Students"
        error="Select at least one student."
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Select at least one student.");
    expect(screen.getByRole("group", { name: "Students" })).toHaveAccessibleDescription(
      "Select at least one student."
    );
  });

  it("announces how many students a search leaves, and nothing before a search", async () => {
    renderSelect();
    const status = screen.getByRole("status");

    expect(status).toHaveTextContent("");
    await userEvent.type(screen.getByRole("textbox", { name: "Students" }), "ali");
    expect(status).toHaveTextContent("1 of 2 students shown.");
    await userEvent.type(screen.getByRole("textbox", { name: "Students" }), "zz");
    expect(status).toHaveTextContent("0 of 2 students shown.");
  });
});

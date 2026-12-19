import userEvent from "@testing-library/user-event";

import { fireEvent, renderWithMantine, screen, within } from "@/test/renderWithMantine";
import { holdSearchAnnouncements, settleSearchAnnouncement } from "@/test/searchAnnouncement";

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

  it("announces how many students a search leaves once typing pauses, and nothing before", () => {
    holdSearchAnnouncements();
    renderSelect();
    const status = screen.getByRole("status");
    const search = screen.getByRole("textbox", { name: "Students" });

    expect(status).toBeEmptyDOMElement();
    fireEvent.change(search, { target: { value: "ali" } });
    expect(status).toBeEmptyDOMElement();
    settleSearchAnnouncement();
    expect(status).toHaveTextContent("1 of 2 students shown.");
    fireEvent.change(search, { target: { value: "alizz" } });
    settleSearchAnnouncement();
    expect(status).toHaveTextContent("0 of 2 students shown.");
  });
});

import type { GraderQuestionStats, RegradeReport } from "@store/grader/grader.logic.api";
import userEvent from "@testing-library/user-event";

import { renderWithMantine, screen, waitFor } from "@/test/renderWithMantine";

import { RegradeWizard } from "./RegradeWizard";

const { mockPreview, mockRun, mockNotify } = vi.hoisted(() => ({
  mockPreview: vi.fn(),
  mockRun: vi.fn(),
  mockNotify: { success: vi.fn(), error: vi.fn() }
}));

vi.mock("@/components/ui/notify", () => ({ notify: mockNotify }));

vi.mock("@store/grader/grader.logic.api", () => ({
  useRegradePreviewMutation: () => [mockPreview, { isLoading: false }],
  useRegradeMutation: () => [mockRun, { isLoading: false }]
}));

vi.mock("./StudentMultiSelect", () => ({
  StudentMultiSelect: () => null
}));

vi.mock("@/components/ui/DataGrid", () => ({
  DataGrid: () => null
}));

const question: GraderQuestionStats = {
  id: 7,
  name: "q1",
  question_type: "mchoice",
  points: 5,
  autograde: "all_or_nothing",
  answered_count: 1,
  total_attempts: 1,
  correct_count: 1,
  average_score: 5
};

const report: RegradeReport = {
  total: 1,
  changed: 0,
  skipped_manual: 0,
  no_submission: 0,
  errors: 0,
  items: []
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPreview.mockReturnValue({ unwrap: () => Promise.resolve(report) });
  mockRun.mockReturnValue({ unwrap: () => Promise.resolve(report) });
});

it("defaults resend off and includes it in the preview and run requests", async () => {
  renderWithMantine(
    <RegradeWizard
      visible
      onHide={vi.fn()}
      assignmentId={42}
      questions={[question]}
      selectedQuestionIds={[7]}
    />
  );

  const resend = screen.getByRole("checkbox", {
    name: "Resend all scores via LTI (force update even unchanged)"
  });
  const recompute = screen.getByRole("checkbox", {
    name: "Recompute assignment totals and push to the LMS"
  });

  expect(resend).not.toBeChecked();
  await userEvent.click(screen.getByRole("button", { name: "Preview" }));
  expect(mockPreview).toHaveBeenCalledWith(
    expect.objectContaining({ resend_all_scores_via_lti: false })
  );

  await userEvent.click(await screen.findByRole("button", { name: "Back" }));
  const resendAfterBack = screen.getByRole("checkbox", {
    name: "Resend all scores via LTI (force update even unchanged)"
  });
  const recomputeAfterBack = screen.getByRole("checkbox", {
    name: "Recompute assignment totals and push to the LMS"
  });

  await userEvent.click(resendAfterBack);
  expect(resendAfterBack).toBeChecked();
  expect(recomputeAfterBack).toBeChecked();
  expect(recomputeAfterBack).toBeDisabled();

  await userEvent.click(screen.getByRole("button", { name: "Preview" }));
  await waitFor(() =>
    expect(mockPreview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        recompute_totals: true,
        resend_all_scores_via_lti: true
      })
    )
  );

  await userEvent.click(await screen.findByRole("button", { name: "Run regrade" }));
  await waitFor(() =>
    expect(mockRun).toHaveBeenCalledWith(
      expect.objectContaining({ resend_all_scores_via_lti: true })
    )
  );
});

it("hands focus to each new step's opening line, which names the step", async () => {
  const { container } = renderWithMantine(
    <RegradeWizard
      visible
      onHide={vi.fn()}
      assignmentId={42}
      questions={[question]}
      selectedQuestionIds={[7]}
    />
  );

  // The stepper's own step buttons do nothing; the opening line names the step.
  expect(container.ownerDocument.querySelector(".mantine-Stepper-root")).toHaveAttribute(
    "aria-hidden",
    "true"
  );
  expect(screen.getByText(/^Step 1 of 2: Options\./)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Preview" }));
  await waitFor(() =>
    expect(screen.getByText(/^Step 2 of 2: Preview\./).closest("p")).toHaveFocus()
  );

  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() =>
    expect(screen.getByText(/^Step 1 of 2: Options\./).closest("p")).toHaveFocus()
  );
});

describe("after running the regrade", () => {
  const runRegrade = async (onHide = vi.fn()) => {
    renderWithMantine(
      <RegradeWizard
        visible
        onHide={onHide}
        assignmentId={42}
        questions={[question]}
        selectedQuestionIds={[7]}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run regrade" }));
    return onHide;
  };

  it("says how many grades changed", async () => {
    mockRun.mockReturnValue({ unwrap: () => Promise.resolve({ ...report, changed: 2 }) });

    const onHide = await runRegrade();

    await waitFor(() =>
      expect(mockNotify.success).toHaveBeenCalledWith("Regrade finished. 2 grades changed.")
    );
    expect(onHide).toHaveBeenCalled();
  });

  it("reports errors as an error", async () => {
    mockRun.mockReturnValue({ unwrap: () => Promise.resolve({ ...report, errors: 1 }) });

    await runRegrade();

    await waitFor(() =>
      expect(mockNotify.error).toHaveBeenCalledWith(
        "Regrade finished with 1 error. No grades changed."
      )
    );
    expect(mockNotify.success).not.toHaveBeenCalled();
  });

  it("keeps the dialog open and says so when the regrade fails", async () => {
    mockRun.mockReturnValue({ unwrap: () => Promise.reject(new Error("boom")) });

    const onHide = await runRegrade();

    await waitFor(() =>
      expect(mockNotify.error).toHaveBeenCalledWith("Couldn't run the regrade. Try again.")
    );
    expect(onHide).not.toHaveBeenCalled();
  });
});

it("stays on the options when the preview fails, and says so", async () => {
  mockPreview.mockReturnValue({ unwrap: () => Promise.reject(new Error("boom")) });

  renderWithMantine(
    <RegradeWizard
      visible
      onHide={vi.fn()}
      assignmentId={42}
      questions={[question]}
      selectedQuestionIds={[7]}
    />
  );
  await userEvent.click(screen.getByRole("button", { name: "Preview" }));

  await waitFor(() =>
    expect(mockNotify.error).toHaveBeenCalledWith("Couldn't preview the regrade. Try again.")
  );
  expect(screen.getByText(/^Step 1 of 2: Options\./)).toBeInTheDocument();
});

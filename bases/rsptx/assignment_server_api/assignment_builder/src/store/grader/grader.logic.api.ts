import { createApi } from "@reduxjs/toolkit/query/react";

import { assignmentApi } from "@/store/assignment/assignment.logic.api";
import { baseQuery } from "@/store/baseQuery";
import { DetailResponse } from "@/types/api";

export interface GraderAssignment {
  id: number;
  name: string;
  description?: string;
  duedate?: string;
  points?: number;
}

export type GraderRole = "instructor" | "delegated_grader";

export interface ScopedGraderAssignment extends GraderAssignment {
  released: boolean;
  blind_grading: boolean;
}

export interface ScopedGraderAssignmentsResponse {
  role: GraderRole;
  assignments: ScopedGraderAssignment[];
}

export interface GraderQuestionStats {
  id: number;
  name: string;
  /** A reading's chapter and section titles; its name is an identifier. */
  title?: string | null;
  question_type: string;
  htmlsrc?: string;
  points: number;
  autograde?: string;
  which_to_grade?: string;

  answered_count: number;

  total_attempts: number;

  correct_count: number;

  graded_count?: number;

  average_score: number;

  avg_percent?: number | null;
}

export interface GraderStudentAnswer {
  sid: string;
  student_label?: string;
  anonymous?: boolean;
  first_name?: string;
  last_name?: string;
  email?: string;
  answer: string | null;
  correct?: boolean | null;
  percent?: number | null;
  timestamp?: string;
  attempts: number;
  score?: number | null;
  /** Only an instructor's own words; the graders' bookkeeping comments
   * ("autograded" and friends) are stripped server side. */
  comment?: string | null;
  /** True when a human set this score, with or without a comment. */
  hand_graded?: boolean;
  max_points: number;
  /** For a selectquestion, the question this student was actually served. The
   * grade is filed under the wrapper but the work is filed under this one, so
   * the preview has to render this one. */
  selected_div_id?: string | null;
  selected_question_type?: string | null;
  selected_htmlsrc?: string | null;
}

export interface GraderAnswerHistoryItem {
  id: number;

  answer: string | Record<string, unknown> | unknown[] | null;
  correct?: boolean | null;
  percent?: number | null;
  timestamp?: string;
  source?: string | null;
  min_height?: number | null;
  drag_width?: number | null;
  drop_width?: number | null;
}

export interface GraderUseinfoItem {
  id: number;
  timestamp?: string;
  event: string;
  act: string;
}

export interface GraderQuestionsResponse {
  assignment: GraderAssignment;
  questions: GraderQuestionStats[];
}

export interface GraderAnswersResponse {
  question: {
    id: number;
    name: string;
    title?: string | null;
    question_type: string;
    htmlsrc?: string;
    max_points: number;
  };
  answers: GraderStudentAnswer[];
}

export interface AnonymousGraderStudentAnswer {
  student_token: string;
  student_label: string;
  answer: string | null;
  correct?: boolean | null;
  percent?: number | null;
  timestamp?: string;
  attempts: number;
  score?: number | null;
  comment?: string | null;
  hand_graded?: boolean;
  max_points: number;
  selected_div_id?: string | null;
  selected_question_type?: string | null;
  selected_htmlsrc?: string | null;
}

export interface AnonymousGraderAnswersResponse {
  question: GraderAnswersResponse["question"];
  answers: AnonymousGraderStudentAnswer[];
}

export const identifyAnonymousGraderAnswers = (
  response?: AnonymousGraderAnswersResponse
): GraderAnswersResponse | undefined =>
  response
    ? {
        question: response.question,
        answers: response.answers.map(({ student_token, student_label, ...answer }) => ({
          ...answer,
          sid: student_token,
          student_label,
          anonymous: true
        }))
      }
    : undefined;

export interface GraderHistoryResponse {
  history: GraderAnswerHistoryItem[];
  useinfo: GraderUseinfoItem[];
}

export interface AnonymousGraderHistoryResponse extends GraderHistoryResponse {
  student_token: string;
}

export interface AnonymousGradeSaveRequest {
  assignmentId: number;
  questionId: number;
  studentToken: string;
  score: number;
  comment?: string;
}

export interface AnonymousGradeSaveResponse {
  student_token: string;
  score: number;
  comment: string;
  recomputed_assignments: number[];
  totals: Record<number, number | null>;
}

export interface GraderSavePayload {
  sid: string;
  div_id: string;
  score: number;
  comment?: string;

  questionId: number;

  assignmentId: number;
}

export interface RegradeRequest {
  assignment_id: number;
  question_ids: number[];
  sids: string[];
  overwrite_manual?: boolean;
  enforce_deadline?: boolean;
  recompute_totals?: boolean;
  resend_all_scores_via_lti?: boolean;
  which_to_grade_override?: string | null;
}

export interface RegradeDiffItem {
  sid: string;
  question_id: number;
  div_id: string;
  old_score?: number | null;
  new_score?: number | null;
  skipped?: string | null;
  error?: string | null;
}

export interface RegradeReport {
  total: number;
  changed: number;
  skipped_manual: number;
  no_submission: number;
  errors: number;
  items: RegradeDiffItem[];
}

export interface AccommodationPayload {
  sids: string[];
  assignment_id?: number | null;
  duedate?: number | null;
  time_limit?: number | null;
  visible?: boolean | null;
  allowLink?: boolean | null;
}

export interface Accommodation {
  row_id: number;
  course_id: number;
  sid: string;
  time_limit?: number | null;
  duedate?: number | null;
  visible?: boolean | null;
  allowLink?: boolean | null;
  assignment_id?: string | null;
}

export interface RosterStudent {
  username: string;
  first_name?: string;
  last_name?: string;
  email?: string;
}

export interface DelegatedGraderUser extends RosterStudent {
  id: number;
}

export interface DelegatedGradersResponse {
  graders: DelegatedGraderUser[];
  eligible_students: DelegatedGraderUser[];
}

export interface RecomputeTotalsRequest {
  assignment_id: number;
  sids: string[];
}

export interface SetReleasedRequest {
  assignment_id: number;
  released: boolean;
}

export interface SetReleasedResponse {
  assignment_id: number;
  released: boolean;
  /**
   * How many students' totals the release sent to the LMS. Releasing is what
   * un-gates LTI passback, so it flushes grades entered while the assignment
   * was hidden. Zero on a hide, and on re-releasing an already-released
   * assignment.
   */
  lms_pushed: number;
}

export interface SetThresholdRequest {
  assignment_id: number;
  threshold_pct: number | null;
}

export interface SetThresholdResponse {
  assignment_id: number;
  threshold_pct: number | null;
}

export interface GradebookAssignment {
  id: number;
  name: string;
  points: number;
  duedate?: string | null;
  released: boolean;
  kind?: "assignment" | "practice";
}

export interface GradebookStudent {
  sid: string;
  /** "First Last" -- how the student is addressed in prose and aria labels. */
  name: string;
  /** "Last, First" -- the order the gradebook rows already arrive in. */
  sort_name?: string;
  /** Preserved from the legacy visible identity columns and mirrored in CSV. */
  email?: string | null;
}

export interface GradebookCell {
  sid: string;
  assignment_id: number;
  score: number | null;
  released: boolean;
  manual_total?: boolean;
}

export interface GradebookResponse {
  assignments: GradebookAssignment[];
  students: GradebookStudent[];
  cells: GradebookCell[];
  averages: Record<string, number | null>;
  /** Courses default to percentages; the show_points course attribute opts into
   * raw points. */
  show_points: boolean;
}

/** One question's worth of a single student's assignment breakdown. */
export interface StudentAssignmentQuestionScore {
  id: number;
  name: string;
  /** A reading's chapter and section titles; its name is an identifier. */
  title?: string | null;
  qnumber?: string | null;
  question_type?: string;
  chapter?: string | null;
  subchapter?: string | null;
  points: number | null;
  reading_assignment?: boolean;
  score: number | null;
  comment?: string | null;
}

export interface StudentAssignmentScoresResponse {
  assignment_id: number;
  assignment_name: string;
  assignment_points: number | null;
  username: string;
  student_name: string;
  total_score: number | null;
  /** A hand-entered total is expected to differ from the sum of the questions. */
  manual_total: boolean;
  questions: StudentAssignmentQuestionScore[];
}

export interface LateStudent {
  username: string;
  name: string;
  first_name?: string | null;
  last_name?: string | null;
  extension_days: number;
  effective_due_date: string;
  first_late_activity_at: string;
}

export interface LateStudentsResponse {
  assignment_id: number;
  assignment_name: string;
  enforce_due: boolean;
  due_date: string;
  course_timezone: string;
  students: LateStudent[];
}

export interface SetManualTotalRequest {
  assignment_id: number;
  sid: string;
  score?: number | null;
  manual: boolean;
}

export interface SetManualTotalResponse {
  assignment_id: number;
  sid: string;
  score: number | null;
  manual_total: boolean;
}

export interface SetGradebookUnitsRequest {
  show_points: boolean;
}

export interface SetGradebookUnitsResponse {
  show_points: boolean;
}

export const GRADEBOOK_CSV_URL = "/assignment/instructor/grader/gradebook.csv";

/** Cache id for one student's breakdown of one assignment. */
export const studentScoresTag = (assignmentId: number, sid: string): string =>
  `${assignmentId}:${sid}`;

export const gradebookCsvFilename = (courseName: string, date: Date = new Date()): string => {
  const safe = (courseName || "course").replace(/[^a-zA-Z0-9_-]+/g, "-");
  const stamp = date.toISOString().slice(0, 10);

  return `gradebook-${safe}-${stamp}.csv`;
};

export const graderApi = createApi({
  reducerPath: "graderApi",
  baseQuery,
  keepUnusedDataFor: 30,
  tagTypes: [
    "GraderQuestions",
    "GraderAnswers",
    "Accommodations",
    "Gradebook",
    "StudentScores",
    "DelegatedGraders"
  ],
  endpoints: (build) => ({
    getScopedGraderAssignments: build.query<ScopedGraderAssignmentsResponse, void>({
      query: () => ({
        method: "GET",
        url: "/assignment/grader/assignments"
      }),
      transformResponse: (r: DetailResponse<ScopedGraderAssignmentsResponse>) => r.detail
    }),
    getScopedGraderQuestions: build.query<GraderQuestionsResponse, number>({
      query: (assignmentId) => ({
        method: "GET",
        url: `/assignment/grader/assignments/${assignmentId}/questions`
      }),
      providesTags: (_res, _err, id) => [{ type: "GraderQuestions", id }],
      transformResponse: (r: DetailResponse<GraderQuestionsResponse>) => r.detail
    }),
    getAnonymousGraderAnswers: build.query<
      AnonymousGraderAnswersResponse,
      { assignmentId: number; questionId: number }
    >({
      query: ({ assignmentId, questionId }) => ({
        method: "GET",
        url: `/assignment/grader/assignments/${assignmentId}/questions/${questionId}/answers`
      }),
      providesTags: (_res, _err, { questionId }) => [{ type: "GraderAnswers", id: questionId }],
      transformResponse: (r: DetailResponse<AnonymousGraderAnswersResponse>) => r.detail
    }),
    getAnonymousGraderHistory: build.query<
      AnonymousGraderHistoryResponse,
      { assignmentId: number; questionId: number; studentToken: string }
    >({
      query: ({ assignmentId, questionId, studentToken }) => ({
        method: "GET",
        url: `/assignment/grader/assignments/${assignmentId}/questions/${questionId}/history?student_token=${encodeURIComponent(
          studentToken
        )}`
      }),
      transformResponse: (r: DetailResponse<AnonymousGraderHistoryResponse>) => r.detail
    }),
    saveAnonymousGrade: build.mutation<AnonymousGradeSaveResponse, AnonymousGradeSaveRequest>({
      query: ({ assignmentId, questionId, studentToken, score, comment }) => ({
        method: "POST",
        url: `/assignment/grader/assignments/${assignmentId}/questions/${questionId}/grade`,
        body: {
          student_token: studentToken,
          score,
          comment: comment ?? ""
        }
      }),
      transformResponse: (r: DetailResponse<AnonymousGradeSaveResponse>) => r.detail,
      invalidatesTags: (_res, _err, { assignmentId, questionId }) => [
        { type: "GraderAnswers", id: questionId },
        { type: "GraderQuestions", id: assignmentId }
      ]
    }),
    getGraderQuestions: build.query<GraderQuestionsResponse, number>({
      query: (assignmentId) => ({
        method: "GET",
        url: `/assignment/instructor/grader/assignments/${assignmentId}/questions`
      }),
      providesTags: (_res, _err, id) => [{ type: "GraderQuestions", id }],
      transformResponse: (r: DetailResponse<GraderQuestionsResponse>) => r.detail
    }),
    getGraderAnswers: build.query<
      GraderAnswersResponse,
      { assignmentId: number; questionId: number }
    >({
      query: ({ assignmentId, questionId }) => ({
        method: "GET",
        url: `/assignment/instructor/grader/questions/answers?assignment_id=${assignmentId}&question_id=${questionId}`
      }),
      providesTags: (_res, _err, { questionId }) => [{ type: "GraderAnswers", id: questionId }],
      transformResponse: (r: DetailResponse<GraderAnswersResponse>) => r.detail
    }),
    getGraderHistory: build.query<
      GraderHistoryResponse,
      { assignmentId: number; questionId: number; sid: string }
    >({
      query: ({ assignmentId, questionId, sid }) => ({
        method: "GET",
        url: `/assignment/instructor/grader/questions/history?assignment_id=${assignmentId}&question_id=${questionId}&sid=${encodeURIComponent(
          sid
        )}`
      }),
      transformResponse: (r: DetailResponse<GraderHistoryResponse>) => r.detail
    }),
    saveGrade: build.mutation<GraderSavePayload, GraderSavePayload>({
      // assignmentId is forwarded as assignment_id so the server can roll the new
      // question grade up into the student's assignment total. Dropping it left
      // grades.score stale after every manual grade.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      query: ({ questionId: _questionId, assignmentId, ...rest }) => ({
        method: "POST",
        url: "/assignment/instructor/grader/grade",
        body: { ...rest, assignment_id: assignmentId }
      }),

      onQueryStarted: async (
        { sid, score, comment, questionId, assignmentId },
        { dispatch, queryFulfilled, getState }
      ) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const state: any = getState();
        const cacheEntries = Object.values(
          state[graderApi.reducerPath]?.queries ?? {}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ) as Array<{ endpointName?: string; originalArgs?: any }>;
        const matching = cacheEntries.filter(
          (e) => e.endpointName === "getGraderAnswers" && e.originalArgs?.questionId === questionId
        );
        const patches = matching.map((entry) =>
          dispatch(
            graderApi.util.updateQueryData(
              "getGraderAnswers",
              entry.originalArgs as { assignmentId: number; questionId: number },
              (draft) => {
                const row = draft.answers.find((a) => a.sid === sid);

                if (row) {
                  row.score = score;
                  if (comment !== undefined) row.comment = comment;
                  // The server marks every saved row as hand graded; mirror
                  // that so the student list stops calling it auto-graded
                  // before the refetch lands.
                  row.hand_graded = true;
                }
              }
            )
          )
        );

        try {
          await queryFulfilled;

          // The save now rolls the assignment total up as well, so the gradebook
          // is stale too. GraderQuestions is deliberately left alone: its stats
          // are shown only on the question list, which refetches when it mounts,
          // and refetching the whole assignment's stats after every save was
          // what made grading slow on large courses.
          if (assignmentId) {
            dispatch(
              graderApi.util.invalidateTags([
                { type: "StudentScores", id: studentScoresTag(assignmentId, sid) },
                "Gradebook"
              ])
            );
          } else {
            dispatch(graderApi.util.invalidateTags(["Gradebook"]));
          }
        } catch {
          patches.forEach((p) => p.undo());
        }
      }
    }),
    regradePreview: build.mutation<RegradeReport, RegradeRequest>({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/grader/regrade/preview",
        body
      }),
      transformResponse: (r: DetailResponse<RegradeReport>) => r.detail
    }),
    regrade: build.mutation<RegradeReport, RegradeRequest>({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/grader/regrade",
        body
      }),
      transformResponse: (r: DetailResponse<RegradeReport>) => r.detail,
      invalidatesTags: (_res, _err, req) => [
        { type: "GraderQuestions", id: req.assignment_id },
        ...req.question_ids.map((id) => ({ type: "GraderAnswers" as const, id })),
        ...req.sids.map((sid) => ({
          type: "StudentScores" as const,
          id: studentScoresTag(req.assignment_id, sid)
        })),
        // A regrade that rolls totals up moves the numbers the gradebook shows.
        "Gradebook" as const
      ]
    }),
    getAccommodations: build.query<{ accommodations: Accommodation[] }, void>({
      query: () => ({
        method: "GET",
        url: "/assignment/instructor/accommodations"
      }),
      providesTags: ["Accommodations"],
      transformResponse: (r: DetailResponse<{ accommodations: Accommodation[] }>) => r.detail
    }),
    upsertAccommodation: build.mutation<unknown, AccommodationPayload>({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/accommodation",
        body
      }),
      invalidatesTags: ["Accommodations"]
    }),
    deleteAccommodation: build.mutation<unknown, number>({
      query: (id) => ({
        method: "DELETE",
        url: `/assignment/instructor/accommodation/${id}`
      }),
      invalidatesTags: ["Accommodations"]
    }),
    getCourseRoster: build.query<RosterStudent[], void>({
      query: () => ({
        method: "GET",
        url: "/assignment/instructor/course_roster"
      }),
      transformResponse: (r: DetailResponse<{ students: RosterStudent[] }>) =>
        r.detail.students ?? []
    }),
    getDelegatedGraders: build.query<DelegatedGradersResponse, void>({
      query: () => ({
        method: "GET",
        url: "/assignment/instructor/delegated_graders"
      }),
      providesTags: ["DelegatedGraders"],
      transformResponse: (r: DetailResponse<DelegatedGradersResponse>) => r.detail
    }),
    grantDelegatedGrader: build.mutation<{ user_id: number }, number>({
      query: (userId) => ({
        method: "POST",
        url: "/assignment/instructor/delegated_graders",
        body: { user_id: userId }
      }),
      transformResponse: (r: DetailResponse<{ user_id: number }>) => r.detail,
      invalidatesTags: ["DelegatedGraders"]
    }),
    revokeDelegatedGrader: build.mutation<{ user_id: number; removed: boolean }, number>({
      query: (userId) => ({
        method: "DELETE",
        url: `/assignment/instructor/delegated_graders/${userId}`
      }),
      transformResponse: (r: DetailResponse<{ user_id: number; removed: boolean }>) => r.detail,
      invalidatesTags: ["DelegatedGraders"]
    }),
    recomputeTotals: build.mutation<
      { assignment_id: number; students: number },
      RecomputeTotalsRequest
    >({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/grader/recompute_totals",
        body
      }),
      transformResponse: (r: DetailResponse<{ assignment_id: number; students: number }>) =>
        r.detail,
      invalidatesTags: (_res, _err, req) => [
        { type: "GraderQuestions", id: req.assignment_id },
        "Gradebook"
      ]
    }),
    setAssignmentReleased: build.mutation<SetReleasedResponse, SetReleasedRequest>({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/grader/release",
        body
      }),
      transformResponse: (r: DetailResponse<SetReleasedResponse>) => r.detail,
      onQueryStarted: async ({ assignment_id, released }, { dispatch, queryFulfilled }) => {
        const patch = dispatch(
          assignmentApi.util.updateQueryData("getAssignments", undefined, (draft) => {
            const target = draft.find((a) => a.id === assignment_id);

            if (target) target.released = released;
          })
        );

        try {
          await queryFulfilled;
          dispatch(assignmentApi.util.invalidateTags([{ type: "Assignments" }]));
        } catch {
          patch.undo();
        }
      }
    }),
    setAssignmentThreshold: build.mutation<SetThresholdResponse, SetThresholdRequest>({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/grader/threshold",
        body
      }),
      transformResponse: (r: DetailResponse<SetThresholdResponse>) => r.detail,
      onQueryStarted: async ({ assignment_id, threshold_pct }, { dispatch, queryFulfilled }) => {
        const patch = dispatch(
          assignmentApi.util.updateQueryData("getAssignments", undefined, (draft) => {
            const target = draft.find((a) => a.id === assignment_id);

            if (target) target.threshold_pct = threshold_pct;
          })
        );

        try {
          await queryFulfilled;
          dispatch(assignmentApi.util.invalidateTags([{ type: "Assignments" }]));
          dispatch(graderApi.util.invalidateTags(["Gradebook"]));
        } catch {
          patch.undo();
        }
      }
    }),
    getGradebook: build.query<GradebookResponse, void>({
      query: () => ({
        method: "GET",
        url: "/assignment/instructor/grader/gradebook/data"
      }),
      providesTags: ["Gradebook"],
      transformResponse: (r: DetailResponse<GradebookResponse>) => r.detail
    }),
    getStudentAssignmentScores: build.query<
      StudentAssignmentScoresResponse,
      { assignmentId: number; sid: string }
    >({
      // username is a query parameter rather than a path segment because
      // usernames are frequently email addresses.
      query: ({ assignmentId, sid }) => ({
        method: "GET",
        url: `/assignment/instructor/assignments/${assignmentId}/student_scores?username=${encodeURIComponent(
          sid
        )}`
      }),
      providesTags: (_res, _err, { assignmentId, sid }) => [
        { type: "StudentScores", id: studentScoresTag(assignmentId, sid) }
      ],
      transformResponse: (r: DetailResponse<StudentAssignmentScoresResponse>) => r.detail
    }),
    getLateStudents: build.query<LateStudentsResponse, number>({
      query: (assignmentId) => ({
        method: "GET",
        url: `/assignment/instructor/assignments/${assignmentId}/late_students`
      }),
      transformResponse: (r: DetailResponse<LateStudentsResponse>) => r.detail
    }),
    setManualTotal: build.mutation<SetManualTotalResponse, SetManualTotalRequest>({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/grader/manual_total",
        body
      }),
      transformResponse: (r: DetailResponse<SetManualTotalResponse>) => r.detail,
      invalidatesTags: (_res, _err, req) => [
        { type: "GraderQuestions", id: req.assignment_id },
        { type: "StudentScores", id: studentScoresTag(req.assignment_id, req.sid) },
        "Gradebook"
      ]
    }),
    setGradebookUnits: build.mutation<SetGradebookUnitsResponse, SetGradebookUnitsRequest>({
      query: (body) => ({
        method: "POST",
        url: "/assignment/instructor/grader/gradebook/units",
        body
      }),
      transformResponse: (r: DetailResponse<SetGradebookUnitsResponse>) => r.detail,
      // The whole table re-reads this flag, so patch the cache rather than
      // refetching the matrix just to change its units.
      onQueryStarted: async ({ show_points }, { dispatch, queryFulfilled }) => {
        const patch = dispatch(
          graderApi.util.updateQueryData("getGradebook", undefined, (draft) => {
            draft.show_points = show_points;
          })
        );

        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      }
    })
  })
});

export const {
  useGetScopedGraderAssignmentsQuery,
  useGetScopedGraderQuestionsQuery,
  useGetAnonymousGraderAnswersQuery,
  useGetAnonymousGraderHistoryQuery,
  useSaveAnonymousGradeMutation,
  useGetGraderQuestionsQuery,
  useGetGraderAnswersQuery,
  useGetGraderHistoryQuery,
  useSaveGradeMutation,
  useRegradePreviewMutation,
  useRegradeMutation,
  useGetAccommodationsQuery,
  useUpsertAccommodationMutation,
  useDeleteAccommodationMutation,
  useGetCourseRosterQuery,
  useGetDelegatedGradersQuery,
  useGrantDelegatedGraderMutation,
  useRevokeDelegatedGraderMutation,
  useRecomputeTotalsMutation,
  useSetAssignmentReleasedMutation,
  useSetAssignmentThresholdMutation,
  useGetGradebookQuery,
  useGetStudentAssignmentScoresQuery,
  useGetLateStudentsQuery,
  useSetManualTotalMutation,
  useSetGradebookUnitsMutation
} = graderApi;

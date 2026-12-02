import { Control, UseFormGetValues, UseFormSetValue } from "react-hook-form";

export type KindOfAssignment = "Regular" | "Peer" | "Timed";

export type Assignment = {
  id: number;
  name: string;
  description: string;
  duedate: string;
  updated_date: string | null;
  visible_on: string | null;
  hidden_on: string | null;
  points: number;
  visible: boolean;
  is_peer: boolean;
  is_timed: boolean;
  nofeedback: boolean;
  nopause: boolean;
  time_limit: number | null;
  peer_async_visible: boolean;
  /** Enrols this assignment in the async peer instruction study. */
  async_study: boolean;
  kind: KindOfAssignment;
  exercises: [];
  all_assignments: [];
  search_results: [];
  question_count: number;
  isAuthorized: boolean;
  released: boolean;
  selectedAssignments: [];
  course: number;
  threshold_pct: number | null;
  allow_self_autograde: null;
  from_source: boolean;
  current_index: number;
  enforce_due: boolean;
  /** Allows delegated course graders to grade without receiving student identities. */
  blind_grading?: boolean | null;
  /** False makes this assignment importable by instructors in other courses. */
  is_private: boolean;
};

export type CreateAssignmentPayload = {
  name: string;
  description: string;
  duedate: string;
  points: number;
  kind: KindOfAssignment;
  time_limit: number | null;
  nofeedback: boolean;
  nopause: boolean;
  peer_async_visible: boolean;
  visible: boolean;
  visible_on: string | null;
  hidden_on: string | null;
  released: boolean;
  enforce_due: boolean;
  blind_grading: boolean;
};

export type CreateAssignmentValidationResponse = [
  {
    type: string;
    loc: string[];
    msg: string;
  }
];

export type GetAssignmentsResponse = {
  assignments: Assignment[];
};

export type GetAssignmentResponse = {
  assignment: Assignment;
};

export type CreateAssignmentExercisePayload = {
  assignment_id: number;
  autograde: null;
  id: number;
  points: number;
  qnumber: string;
  question_id: number;
  which_to_grade: "best_answer";
};

export type AssignmentFormProps = {
  control: Control<Assignment>;
  setValue: UseFormSetValue<Assignment>;
  getValues: UseFormGetValues<Assignment>;
};

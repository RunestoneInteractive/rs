import { describe, expect, it } from "vitest";

import {
  maskStudentIdentities,
  presentationStudentKey,
  resolvePresentationStudentKey
} from "./GraderPrivacyContext";

const answers = [
  {
    sid: "alice@example.com",
    first_name: "Alice",
    last_name: "Able",
    email: "alice@example.com",
    answer: "A",
    attempts: 1,
    max_points: 5
  },
  {
    sid: "bob",
    first_name: "Bob",
    last_name: "Baker",
    answer: "B",
    attempts: 1,
    max_points: 5
  }
];

describe("grader presentation privacy", () => {
  it("masks visible identity while retaining the internal sid used by grading APIs", () => {
    const masked = maskStudentIdentities(answers);

    expect(masked[0]).toMatchObject({
      sid: "alice@example.com",
      student_label: "Student 1",
      anonymous: true
    });
    expect(masked[0].first_name).toBeUndefined();
    expect(masked[0].last_name).toBeUndefined();
    expect(masked[0].email).toBeUndefined();
  });

  it("uses reversible anonymous route keys", () => {
    expect(presentationStudentKey(answers, "alice@example.com")).toBe("anonymous-student-1");
    expect(resolvePresentationStudentKey(answers, "anonymous-student-2")).toBe("bob");
    expect(resolvePresentationStudentKey(answers, "anonymous-student-99")).toBeUndefined();
  });
});

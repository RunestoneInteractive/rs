import { GraderStudentAnswer } from "@store/grader/grader.logic.api";
import React, { createContext, useContext, useMemo, useState } from "react";

const STORAGE_KEY = "grader.hideStudentIdentities";
const ROUTE_PREFIX = "anonymous-student-";

interface GraderPrivacyValue {
  hideStudentIdentities: boolean;
  setHideStudentIdentities: (hidden: boolean) => void;
}

const GraderPrivacyContext = createContext<GraderPrivacyValue | null>(null);

export const presentationStudentKey = (
  answers: ReadonlyArray<GraderStudentAnswer>,
  sid: string
): string => {
  const index = answers.findIndex((answer) => answer.sid === sid);

  return index >= 0 ? `${ROUTE_PREFIX}${index + 1}` : sid;
};

export const resolvePresentationStudentKey = (
  answers: ReadonlyArray<GraderStudentAnswer>,
  routeKey?: string
): string | undefined => {
  if (!routeKey?.startsWith(ROUTE_PREFIX)) return routeKey;
  const index = Number(routeKey.slice(ROUTE_PREFIX.length)) - 1;

  return Number.isInteger(index) && index >= 0 ? answers[index]?.sid : undefined;
};

export const maskStudentIdentities = (
  answers: ReadonlyArray<GraderStudentAnswer>
): GraderStudentAnswer[] =>
  answers.map((answer, index) => ({
    ...answer,
    anonymous: true,
    student_label: `Student ${index + 1}`,
    first_name: undefined,
    last_name: undefined,
    email: undefined
  }));

export const GraderPrivacyProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [hideStudentIdentities, setHidden] = useState(
    () => sessionStorage.getItem(STORAGE_KEY) === "true"
  );
  const value = useMemo<GraderPrivacyValue>(
    () => ({
      hideStudentIdentities,
      setHideStudentIdentities: (hidden) => {
        sessionStorage.setItem(STORAGE_KEY, String(hidden));
        setHidden(hidden);
      }
    }),
    [hideStudentIdentities]
  );

  return <GraderPrivacyContext.Provider value={value}>{children}</GraderPrivacyContext.Provider>;
};

export const useGraderPrivacy = (): GraderPrivacyValue => {
  const value = useContext(GraderPrivacyContext);

  if (!value) throw new Error("useGraderPrivacy must be used within GraderPrivacyProvider");
  return value;
};

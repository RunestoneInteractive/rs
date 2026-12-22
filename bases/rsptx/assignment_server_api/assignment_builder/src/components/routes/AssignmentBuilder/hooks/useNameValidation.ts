import { useCallback, useEffect, useState } from "react";
import { UseFormWatch } from "react-hook-form";

import { Assignment } from "@/types/assignment";

/**
 * The error for an assignment name, or null when it is usable: a name is
 * required, and two assignments may not share one, whatever their case.
 */
export const getNameError = (
  name: string,
  otherAssignments: Pick<Assignment, "name">[]
): string | null => {
  if (!name || !name.trim()) {
    return "Assignment name is required";
  }
  if (otherAssignments.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
    return "An assignment with this name already exists. Pick another name.";
  }
  return null;
};

/**
 * The values to save from the edit form. An empty or duplicate name stays in
 * the field with its error and is left out, so the assignment keeps its last
 * good name while the other changes save.
 */
export const omitInvalidName = (
  values: Partial<Assignment>,
  otherAssignments: Pick<Assignment, "name">[]
): Partial<Assignment> => {
  if (values.name === undefined || !getNameError(values.name, otherAssignments)) {
    return values;
  }
  const valuesToSave = { ...values };

  delete valuesToSave.name;
  return valuesToSave;
};

interface UseNameValidationProps {
  assignments: Assignment[];
  watch: UseFormWatch<Assignment>;
}

export const useNameValidation = ({ assignments, watch }: UseNameValidationProps) => {
  const [nameError, setNameError] = useState<string | null>(null);
  const [canProceed, setCanProceed] = useState(false);
  const [isNameTouched, setIsNameTouched] = useState(false);

  const validateName = useCallback(
    (name: string): string | null => getNameError(name, assignments),
    [assignments]
  );

  const validateAndUpdateState = useCallback(
    (name: string | undefined) => {
      const currentName = name ?? "";
      const error = validateName(currentName);
      const isValid = Boolean(currentName.trim()) && !error;

      setNameError(isNameTouched ? error : null);
      setCanProceed(isValid);
    },
    [validateName, isNameTouched]
  );

  useEffect(() => {
    const subscription = watch((value, { name: fieldName }) => {
      if (fieldName === "name") {
        setIsNameTouched(true);
      }
      validateAndUpdateState(value.name);
    });

    return () => subscription.unsubscribe();
  }, [watch, validateAndUpdateState]);

  // Initial validation for canProceed
  useEffect(() => {
    validateAndUpdateState(watch("name"));
  }, [validateAndUpdateState, watch]);

  // Show the error for a name that was never typed in, such as when Next is
  // pressed on an empty form.
  const showNameError = useCallback(() => {
    setIsNameTouched(true);
    setNameError(validateName(watch("name") ?? ""));
  }, [validateName, watch]);

  return {
    nameError: isNameTouched ? nameError : null,
    canProceed,
    validateName,
    showNameError
  };
};

import { notify } from "@components/ui/notify";
import { NumberInput } from "@mantine/core";
import { useState } from "react";

import { Exercise } from "@/types/exercises";

import styles from "./ActivitiesRequiredCell.module.css";

interface ActivitiesRequiredCellProps {
  value: number;
  exercise: Exercise;
  onUpdate: (itemId: number, fieldName: string, value: number) => void;
  itemId: number;
}

const MIN_ACTIVITIES = 1;

export const ActivitiesRequiredCell = ({
  value,
  exercise,
  onUpdate,
  itemId
}: ActivitiesRequiredCellProps) => {
  const savedValue = value || MIN_ACTIVITIES;
  const [currentValue, setCurrentValue] = useState<number | string>(savedValue);
  const [isTooMany, setIsTooMany] = useState(false);
  const label = exercise.sub_chapter_name || exercise.title || exercise.name;

  const handleValueChange = (next: number | string) => {
    const numValue = typeof next === "number" ? next : parseInt(next, 10) || MIN_ACTIVITIES;
    const activityCount = Math.max(exercise.numQuestions ?? 0, MIN_ACTIVITIES);

    if (numValue > activityCount) {
      // The number stays in the field, marked, while it has focus, so it can
      // be corrected; it is never saved.
      setCurrentValue(next);
      setIsTooMany(true);
      notify.error({
        title: "Too many required activities",
        message: `Required activities (${numValue}) for ${label} can't exceed its activity count (${activityCount}). It stays at ${savedValue}.`
      });
      return;
    }

    setIsTooMany(false);
    setCurrentValue(numValue);
    onUpdate(itemId, "activities_required", numValue);
  };

  // Leaving the field shows the saved number again in place of one too high.
  const handleBlur = () => {
    if (isTooMany) {
      setIsTooMany(false);
      setCurrentValue(savedValue);
    }
  };

  return (
    <NumberInput
      classNames={{ root: styles.root, wrapper: styles.wrapper, input: styles.control }}
      variant="unstyled"
      hideControls
      aria-label={`Required activities for ${label}`}
      // Sets aria-invalid and shows the number in the error color.
      error={isTooMany}
      min={MIN_ACTIVITIES}
      max={Math.max(exercise.numQuestions ?? 0, MIN_ACTIVITIES)}
      // Clamping on blur would save the maximum in place of a number that
      // was too high; handleBlur puts the saved number back instead.
      clampBehavior="none"
      value={currentValue}
      onChange={handleValueChange}
      onBlur={handleBlur}
    />
  );
};

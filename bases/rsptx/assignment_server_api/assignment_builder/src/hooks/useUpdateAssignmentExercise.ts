import { notify } from "@components/ui/notify";
import { useUpdateAssignmentExercisesMutation } from "@store/assignmentExercise/assignmentExercise.logic.api";

import { useSelectedAssignment } from "@/hooks/useSelectedAssignment";
import { UpdateAssignmentExercisesPayload } from "@/types/exercises";

const itemNoun = (count: number, isReading: boolean) => {
  const noun = isReading ? "reading" : "exercise";

  return count === 1 ? noun : `${noun}s`;
};

export const getExercisesUpdateMessage = (
  addedCount: number,
  removedCount: number,
  isReading = false
): string => {
  if (addedCount && removedCount) {
    return `Added ${addedCount}, removed ${removedCount} ${itemNoun(removedCount, isReading)}`;
  }
  if (addedCount) {
    return `Added ${addedCount} ${itemNoun(addedCount, isReading)}`;
  }
  return `Removed ${removedCount} ${itemNoun(removedCount, isReading)}`;
};

export const useUpdateAssignmentExercise = () => {
  const { selectedAssignment } = useSelectedAssignment();
  const [updateAssignmentExercisesPut, { isLoading: isUpdating }] =
    useUpdateAssignmentExercisesMutation();

  const updateAssignmentExercises = async (
    {
      idsToAdd = [],
      idsToRemove = [],
      isReading
    }: Omit<UpdateAssignmentExercisesPayload, "assignmentId">,
    onSuccess: Awaited<VoidFunction> | VoidFunction = () => {}
  ) => {
    if (!idsToAdd.length && !idsToRemove.length) {
      return;
    }

    const response = await updateAssignmentExercisesPut({
      assignmentId: selectedAssignment!.id,
      isReading,
      idsToAdd,
      idsToRemove
    });

    if (response.error) {
      notify.error(`Couldn't update ${isReading ? "readings" : "exercises"}. Try again.`);
      return;
    }

    notify.success(getExercisesUpdateMessage(idsToAdd.length, idsToRemove.length, isReading));

    await onSuccess();

    return response;
  };

  return {
    updateAssignmentExercises,
    isUpdating
  };
};

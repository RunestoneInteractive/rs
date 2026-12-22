import { Editor } from "@components/routes/AssignmentBuilder/components/exercises/components/TipTap/Editor";
import { Icon } from "@components/ui/Icon";
import { FC } from "react";

import { useValidation } from "../../../shared/ExerciseLayout";
import styles from "../../../shared/styles/CreateExercise.module.css";
import { isTipTapContentEmpty } from "../../../utils/validation";

interface DragAndDropInstructionsProps {
  instructions: string;
  onChange: (instructions: string) => void;
}

export const DragAndDropInstructions: FC<DragAndDropInstructionsProps> = ({
  instructions,
  onChange
}) => {
  const { shouldShowValidation } = useValidation();
  const isEmpty = isTipTapContentEmpty(instructions);
  const shouldShowError = isEmpty && shouldShowValidation;

  return (
    <>
      <div className={`${styles.questionEditor} ${shouldShowError ? styles.emptyEditor : ""}`}>
        <Editor content={instructions} onChange={onChange} ariaLabel="Statement" />
      </div>

      <div className={styles.questionTips}>
        <Icon name="lightbulb" style={{ marginRight: "4px" }} />
        <span>
          Tip: Clear instructions help students understand how to properly complete the drag and
          drop exercise
        </span>
      </div>
    </>
  );
};

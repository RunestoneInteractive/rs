import { Editor } from "@components/routes/AssignmentBuilder/components/exercises/components/TipTap/Editor";
import { Icon } from "@components/ui/Icon";
import { FC } from "react";

import { useValidation } from "../../../shared/ExerciseLayout";
import styles from "../../../shared/styles/CreateExercise.module.css";
import { isTipTapContentEmpty } from "../../../utils/validation";

interface InstructionsEditorProps {
  instructions: string;
  onChange: (instructions: string) => void;
}

export const InstructionsEditor: FC<InstructionsEditorProps> = ({ instructions, onChange }) => {
  const { shouldShowValidation } = useValidation();
  const isEmpty = isTipTapContentEmpty(instructions);
  const shouldShowError = isEmpty && shouldShowValidation;

  return (
    <>
      <div className={`${styles.questionEditor} ${shouldShowError ? styles.emptyEditor : ""}`}>
        <Editor content={instructions} onChange={onChange} ariaLabel="Instructions" />
      </div>

      <div className={styles.questionTips}>
        <Icon name="lightbulb" style={{ marginRight: "4px" }} />
        <span>
          Tip: Be concise and specific with your instructions for better understanding. Type / in
          the editor for a menu of options.
        </span>
      </div>
    </>
  );
};

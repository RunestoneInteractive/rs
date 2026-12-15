import { Switch, Text, Tooltip } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useGetAssignmentsQuery } from "@store/assignment/assignment.logic.api";
import { useSetAssignmentReleasedMutation } from "@store/grader/grader.logic.api";
import React from "react";

import { Icon } from "@/components/ui/Icon";
import { notify } from "@/components/ui/notify";

import styles from "../Grader.module.css";

interface ReleaseGradesControlProps {
  assignmentId: number;
  disabled?: boolean;
}

export const ReleaseGradesControl: React.FC<ReleaseGradesControlProps> = ({
  assignmentId,
  disabled = false
}) => {
  const { data: assignments } = useGetAssignmentsQuery();
  const [setReleased, { isLoading }] = useSetAssignmentReleasedMutation();

  const assignment = assignments?.find((a) => a.id === assignmentId);

  if (!assignment) return null;

  const released = assignment.released;
  const name = assignment.name;

  const apply = async (next: boolean) => {
    try {
      const res = await setReleased({ assignment_id: assignmentId, released: next }).unwrap();

      if (!next) {
        notify.success("Grades hidden from students");
        return;
      }
      // Releasing is also what un-gates LTI passback, so it flushes grades
      // entered while the assignment was hidden. Only say so when a linked LMS
      // actually received something.
      notify.success(
        res.lms_pushed
          ? `Grades released to students, and ${res.lms_pushed} sent to your LMS`
          : "Grades released to students"
      );
    } catch {
      notify.error("Couldn't update grade visibility. Try again.");
    }
  };

  const confirm = (next: boolean) => {
    modals.openConfirmModal({
      title: next ? "Release grades" : "Hide grades",
      closeButtonProps: {
        "aria-label": next ? "Close release grades dialog" : "Close hide grades dialog"
      },
      children: (
        <Text size="sm">
          {next ? (
            <>Release grades to students for &quot;{name}&quot;? Students will see their scores.</>
          ) : (
            <>
              Hide grades from students for &quot;{name}&quot;? They will no longer see their
              scores.
            </>
          )}
        </Text>
      ),
      labels: { confirm: next ? "Release" : "Hide", cancel: "Cancel" },
      confirmProps: next ? undefined : { color: "red" },
      onConfirm: () => apply(next)
    });
  };

  return (
    <Tooltip
      label={released ? "Students can see their scores" : "Scores are hidden from students"}
      position="bottom"
    >
      <div className={styles.releaseControl}>
        <Icon name={released ? "eye" : "eye-slash"} size={14} />
        <Switch
          size="sm"
          checked={released}
          // Not disabled while saving: the dialog hands focus back to the
          // switch as the save starts, and a disabled switch can't take it.
          // A press during the save is ignored instead.
          disabled={disabled}
          onChange={(e) => {
            if (!isLoading) confirm(e.currentTarget.checked);
          }}
          // One label for both states, read with the switch's on or off; the
          // icon beside it shows which.
          label="Grades released"
        />
      </div>
    </Tooltip>
  );
};

export default ReleaseGradesControl;

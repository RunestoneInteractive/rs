import { Badge, Button, Group, NumberInput, Popover, Stack, Text } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useGetAssignmentsQuery } from "@store/assignment/assignment.logic.api";
import { useSetAssignmentThresholdMutation } from "@store/grader/grader.logic.api";
import React, { useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Icon } from "@/components/ui/Icon";
import { notify } from "@/components/ui/notify";

import styles from "../Grader.module.css";

interface ThresholdControlProps {
  assignmentId: number;
  disabled?: boolean;
}

const RANGE_ERROR = "Enter a percentage from 0 to 100.";

const fractionToPercent = (fraction: number | null): number | null =>
  fraction === null || fraction === undefined ? null : Math.round(fraction * 1000) / 10;

export const ThresholdControl: React.FC<ThresholdControlProps> = ({
  assignmentId,
  disabled = false
}) => {
  const { data: assignments } = useGetAssignmentsQuery();
  const [setThreshold, { isLoading }] = useSetAssignmentThresholdMutation();
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const targetRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const assignment = assignments?.find((a) => a.id === assignmentId);
  const currentPercent = fractionToPercent(assignment?.threshold_pct ?? null);
  const [value, setValue] = useState<number | "">(currentPercent ?? "");

  if (!assignment) return null;

  const hasThreshold = currentPercent !== null;
  const name = assignment.name;

  // The popover's controls go away when it closes, so focus goes back to the
  // button that opened it rather than to the top of the page.
  const closeToTarget = () => {
    setOpened(false);
    targetRef.current?.focus();
  };

  const apply = async (fraction: number | null) => {
    try {
      await setThreshold({ assignment_id: assignmentId, threshold_pct: fraction }).unwrap();
      notify.success(
        fraction === null
          ? "Threshold cleared. Recompute totals to apply."
          : "Threshold set. Recompute totals to apply."
      );
      closeToTarget();
    } catch {
      notify.error("Couldn't update the threshold. Try again.");
    }
  };

  const confirmSet = () => {
    const pct = typeof value === "number" ? value : Number.NaN;

    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      // Shown under the field, which then takes focus, so the message is read
      // with it. The field is marked invalid before focus arrives.
      flushSync(() => setError(RANGE_ERROR));
      inputRef.current?.focus();
      return;
    }
    // The confirmation replaces the popover. Focus moves to the Threshold
    // button first, so that is where the confirmation returns it.
    closeToTarget();
    modals.openConfirmModal({
      title: "Set threshold scoring",
      children: (
        <Text size="sm">
          Award full points to students above {pct}% on &quot;{name}&quot;? Totals update on the
          next recompute.
        </Text>
      ),
      labels: { confirm: "Set threshold", cancel: "Cancel" },
      onConfirm: () => apply(pct / 100)
    });
  };

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      withArrow
      trapFocus
      shadow="md"
    >
      <Popover.Target>
        <Button
          ref={targetRef}
          size="xs"
          variant={hasThreshold ? "light" : "subtle"}
          leftSection={<Icon name="percentage" size={14} />}
          disabled={disabled}
          onClick={() => setOpened((o) => !o)}
          className={styles.thresholdControl}
        >
          {hasThreshold ? `Threshold ${currentPercent}%` : "Threshold"}
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs" className={styles.thresholdForm}>
          <Group justify="space-between">
            <Text size="sm" fw={600}>
              Threshold scoring
            </Text>
            <Badge color={hasThreshold ? "blue" : "gray"} variant="light">
              {hasThreshold ? `${currentPercent}%` : "Off"}
            </Badge>
          </Group>
          <NumberInput
            ref={inputRef}
            // As the field's description, the explanation is read when focus
            // lands in the field.
            description="Students scoring above this percentage receive full points on recompute."
            value={value}
            onChange={(v) => {
              setValue(v === "" ? "" : Number(v) || 0);
              setError(null);
            }}
            min={0}
            max={100}
            // An out-of-range value stays as typed and is reported, rather
            // than silently changed when focus leaves the field.
            clampBehavior="none"
            suffix="%"
            aria-label="Threshold percentage"
            error={error}
            disabled={isLoading}
          />
          <Group justify="space-between">
            <Button
              size="xs"
              variant="default"
              disabled={!hasThreshold}
              // Ignored while saving rather than disabled, which would drop
              // keyboard focus.
              onClick={() => {
                if (!isLoading) apply(null);
              }}
            >
              Clear
            </Button>
            <Button size="xs" onClick={confirmSet}>
              Set threshold
            </Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
};

export default ThresholdControl;

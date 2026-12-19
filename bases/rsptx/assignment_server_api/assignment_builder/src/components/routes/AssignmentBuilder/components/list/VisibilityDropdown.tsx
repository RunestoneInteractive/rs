import { Icon, PrimeIconName } from "@components/ui/Icon";
import { Button, Group, Popover, Radio, Stack, Text, UnstyledButton } from "@mantine/core";
import { KeyboardEvent, useId, useState } from "react";

import { Assignment } from "@/types/assignment";

import { DateTimePicker } from "../../../../ui/DateTimePicker";
import {
  adjustDatesForHiddenOnChange,
  adjustDatesForVisibleOnChange,
  applyModeDateDefaults
} from "../edit/visibilityDates";
import { getVisibilityMode, getVisibilityValues, VisibilityMode } from "../edit/visibilityMode";

import { getVisibilityStatus, VisibilityChip } from "./VisibilityStatusBadge";
import styles from "./VisibilityStatusBadge.module.css";

interface VisibilityDropdownProps {
  assignment: Assignment;
  onChange: (
    assignment: Assignment,
    data: { visible: boolean; visible_on: string | null; hidden_on: string | null }
  ) => void;
}

const modeOf = (assignment: Assignment): VisibilityMode =>
  getVisibilityMode(assignment.visible, assignment.visible_on, assignment.hidden_on);

interface RadioOption {
  value: VisibilityMode;
  label: string;
  icon: PrimeIconName;
  color: string;
}

const RADIO_OPTIONS: RadioOption[] = [
  { value: "hidden", label: "Hidden", icon: "eye-slash", color: "var(--rs-text-muted)" },
  { value: "visible", label: "Visible", icon: "eye", color: "var(--rs-success-text)" },
  {
    value: "scheduled_visible",
    label: "Visible on…",
    icon: "clock",
    color: "var(--rs-info-text)"
  },
  {
    value: "scheduled_hidden",
    label: "Hidden on…",
    icon: "calendar-times",
    color: "var(--rs-info-text)"
  },
  {
    value: "scheduled_period",
    label: "Visible during period",
    icon: "calendar",
    color: "var(--rs-info-text)"
  }
];

const radioLabel = (option: RadioOption) => (
  <Group gap={4} align="center" wrap="nowrap">
    <Icon name={option.icon} size={14} color={option.color} />
    <Text size="sm">{option.label}</Text>
  </Group>
);

/**
 * A row's visibility chip, and the popover that changes it.
 *
 * Choosing an option only drafts the change; Apply saves it, and Escape or a
 * click outside drops it. Radio buttons select as the arrow keys move between
 * them, so saving on every change would save each option a keyboard passed on
 * the way, briefly showing a hidden assignment to students.
 */
export const VisibilityDropdown = ({ assignment, onChange }: VisibilityDropdownProps) => {
  const periodInputId = useId();
  const [opened, setOpened] = useState(false);
  const [mode, setMode] = useState<VisibilityMode>(() => modeOf(assignment));
  const [visibleOn, setVisibleOn] = useState<string | null>(assignment.visible_on);
  const [hiddenOn, setHiddenOn] = useState<string | null>(assignment.hidden_on);
  const [calendarOpened, setCalendarOpened] = useState(false);

  const status = getVisibilityStatus(assignment);

  // The checked option takes focus when the popover opens.
  const autofocusIf = (value: VisibilityMode) => ({
    "data-autofocus": mode === value || undefined
  });

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setMode(modeOf(assignment));
      setVisibleOn(assignment.visible_on);
      setHiddenOn(assignment.hidden_on);
    } else {
      setCalendarOpened(false);
    }
    setOpened(next);
  };

  const focusPeriodDateInput = (
    event: KeyboardEvent<HTMLElement>,
    targetId: string,
    backwards = false
  ) => {
    if (
      event.currentTarget.tagName === "INPUT" &&
      event.key === "Tab" &&
      event.shiftKey === backwards
    ) {
      event.preventDefault();
      document.getElementById(targetId)?.focus();
    }
  };

  const handleModeChange = (newMode: VisibilityMode) => {
    const dates = applyModeDateDefaults(newMode, visibleOn, hiddenOn);

    setMode(newMode);
    setVisibleOn(dates.visibleOn);
    setHiddenOn(dates.hiddenOn);
  };

  const handleVisibleOnChange = (val: string) => {
    const dates = adjustDatesForVisibleOnChange(mode, val, hiddenOn);

    setVisibleOn(dates.visibleOn);
    setHiddenOn(dates.hiddenOn);
  };

  const handleHiddenOnChange = (val: string) => {
    const dates = adjustDatesForHiddenOnChange(mode, visibleOn, val);

    setVisibleOn(dates.visibleOn);
    setHiddenOn(dates.hiddenOn);
  };

  const handleApply = () => {
    const values = getVisibilityValues(mode, visibleOn, hiddenOn);
    const unchanged =
      values.visible === Boolean(assignment.visible) &&
      values.visible_on === (assignment.visible_on ?? null) &&
      values.hidden_on === (assignment.hidden_on ?? null);

    handleOpenChange(false);
    if (!unchanged) {
      onChange(assignment, values);
    }
  };

  return (
    <Popover
      width={300}
      position="bottom"
      withArrow
      trapFocus
      returnFocus
      // While a date's calendar is open, Escape and clicks on it belong to the
      // calendar; closing the popover would drop the unapplied choice.
      closeOnClickOutside={!calendarOpened}
      closeOnEscape={!calendarOpened}
      opened={opened}
      onChange={handleOpenChange}
    >
      <Popover.Target>
        <UnstyledButton
          className={styles.trigger}
          data-expanded={opened || undefined}
          onClick={() => handleOpenChange(!opened)}
          aria-label={`${status.label}. Change visibility of ${assignment.name}`}
          title={status.tooltip || "Click to change visibility"}
        >
          <VisibilityChip status={status} />
          <span className={styles.chevron}>
            <Icon name="chevron-down" size={13} color="currentColor" />
          </span>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown>
        <Radio.Group
          label="Visibility status"
          styles={{ label: { fontWeight: 600, marginBottom: "var(--mantine-spacing-sm)" } }}
          value={mode}
          onChange={(value) => handleModeChange(value as VisibilityMode)}
        >
          <Stack gap="sm">
            <Radio value="hidden" label={radioLabel(RADIO_OPTIONS[0])} {...autofocusIf("hidden")} />
            <Radio
              value="visible"
              label={radioLabel(RADIO_OPTIONS[1])}
              {...autofocusIf("visible")}
            />

            <Radio
              value="scheduled_visible"
              label={radioLabel(RADIO_OPTIONS[2])}
              {...autofocusIf("scheduled_visible")}
            />
            {mode === "scheduled_visible" && (
              <Stack pl="xl">
                <DateTimePicker
                  value={visibleOn}
                  onChange={handleVisibleOnChange}
                  ariaLabel="Visible on date"
                  onCalendarOpen={() => setCalendarOpened(true)}
                  onCalendarClose={() => setCalendarOpened(false)}
                />
              </Stack>
            )}

            <Radio
              value="scheduled_hidden"
              label={radioLabel(RADIO_OPTIONS[3])}
              {...autofocusIf("scheduled_hidden")}
            />
            {mode === "scheduled_hidden" && (
              <Stack pl="xl">
                <DateTimePicker
                  value={hiddenOn}
                  onChange={handleHiddenOnChange}
                  ariaLabel="Hidden on date"
                  onCalendarOpen={() => setCalendarOpened(true)}
                  onCalendarClose={() => setCalendarOpened(false)}
                />
              </Stack>
            )}

            <Radio
              value="scheduled_period"
              label={radioLabel(RADIO_OPTIONS[4])}
              {...autofocusIf("scheduled_period")}
            />
            {mode === "scheduled_period" && (
              <Stack pl="xl" gap="xs">
                <div>
                  <Text size="xs" mb={4}>
                    From:
                  </Text>
                  <DateTimePicker
                    id={`${periodInputId}-start`}
                    value={visibleOn}
                    onChange={handleVisibleOnChange}
                    ariaLabel="Visible from date"
                    onCalendarOpen={() => setCalendarOpened(true)}
                    onCalendarClose={() => setCalendarOpened(false)}
                    onKeyDown={(event) => focusPeriodDateInput(event, `${periodInputId}-end`)}
                  />
                </div>
                <div>
                  <Text size="xs" mb={4}>
                    Until:
                  </Text>
                  <DateTimePicker
                    id={`${periodInputId}-end`}
                    value={hiddenOn}
                    onChange={handleHiddenOnChange}
                    ariaLabel="Visible until date"
                    onCalendarOpen={() => setCalendarOpened(true)}
                    onCalendarClose={() => setCalendarOpened(false)}
                    onKeyDown={(event) =>
                      focusPeriodDateInput(event, `${periodInputId}-start`, true)
                    }
                  />
                </div>
              </Stack>
            )}
          </Stack>
        </Radio.Group>
        <Button size="xs" fullWidth mt="sm" onClick={handleApply}>
          Apply
        </Button>
      </Popover.Dropdown>
    </Popover>
  );
};

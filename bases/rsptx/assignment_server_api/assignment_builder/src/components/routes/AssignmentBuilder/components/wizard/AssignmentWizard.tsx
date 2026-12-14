import { Icon, PrimeIconName } from "@components/ui/Icon";
import {
  Button,
  Checkbox,
  NumberInput,
  Radio,
  SegmentedControl,
  Stepper,
  Textarea,
  TextInput,
  VisuallyHidden
} from "@mantine/core";
import classNames from "classnames";
import { useEffect, useRef, useState } from "react";
import { Control, Controller, UseFormSetValue, UseFormWatch } from "react-hook-form";

import stepperStyles from "@/components/ui/WizardStepper.module.css";
import { useRouteHeadingFocus } from "@/hooks/useRouteHeadingFocus";
import { Assignment, KindOfAssignment } from "@/types/assignment";

import { DateTimePicker } from "../../../../ui/DateTimePicker";
import { CourseTimezoneNotice } from "../edit/CourseTimezoneNotice";
import { VisibilityControl } from "../edit/VisibilityControl";

import styles from "./AssignmentWizard.module.css";

const YES_NO_OPTIONS = [
  { label: "Yes", value: "true" },
  { label: "No", value: "false" }
];

const YES_NO_INVERTED_OPTIONS = [
  { label: "Yes", value: "false" },
  { label: "No", value: "true" }
];

const WIZARD_STEPS: ("basic" | "type" | "visibility")[] = ["basic", "type", "visibility"];

const DEFAULT_TIME_LIMIT_MINUTES = 60;

interface AssignmentWizardProps {
  control: Control<Assignment>;
  wizardStep: "basic" | "type" | "visibility";
  nameError: string | null;
  canProceed: boolean;
  /** Shows the name's error, for a Next pressed before the name is valid. */
  onShowNameError: () => void;
  isCreating?: boolean;
  onBack: () => void;
  onNext: () => void;
  onComplete: () => void;
  onNameChange: (value: string) => void;
  onTypeSelect: (type: KindOfAssignment) => void;
  watch: UseFormWatch<Assignment>;
  setValue: UseFormSetValue<Assignment>;
}

const wizardSteps = [
  { label: "Basic info" },
  { label: "Assignment type" },
  { label: "Visibility" }
];

/**
 * Screen-reader text that opens each step's heading. The visual stepper is
 * hidden from screen readers: its steps are buttons that do nothing, and it
 * shows which step is current only by color.
 */
const StepPosition = ({ step }: { step: "basic" | "type" | "visibility" }) => (
  <VisuallyHidden>
    Step {WIZARD_STEPS.indexOf(step) + 1} of {WIZARD_STEPS.length}:{" "}
  </VisuallyHidden>
);

const assignmentTypeCards: {
  type: KindOfAssignment;
  icon: PrimeIconName;
  description: string;
  displayName: string;
}[] = [
  {
    type: "Regular",
    icon: "file",
    description: "Standard assignment with exercises and readings",
    displayName: "Regular"
  },
  {
    type: "Timed",
    icon: "clock",
    description: "Quiz or exam with optional pause, feedback, and time settings",
    displayName: "Quiz/Exam"
  },
  {
    type: "Peer",
    icon: "users",
    description: "Peer instruction assignment with async options",
    displayName: "Peer"
  }
];

export const AssignmentWizard = ({
  control,
  wizardStep,
  nameError,
  canProceed,
  onShowNameError,
  isCreating = false,
  onBack,
  onNext,
  onComplete,
  onNameChange,
  onTypeSelect,
  watch,
  setValue
}: AssignmentWizardProps) => {
  const headingRef = useRouteHeadingFocus(window.location.pathname);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [nameFocusRequest, setNameFocusRequest] = useState(0);

  // Focus the name once its error is on screen, so a screen reader reads the
  // two together.
  useEffect(() => {
    if (nameFocusRequest > 0) {
      nameInputRef.current?.focus();
    }
  }, [nameFocusRequest]);

  // Next stays available, so the keyboard can reach it and pressing it
  // explains what is missing.
  const handleBasicNext = () => {
    if (!canProceed) {
      onShowNameError();
      setNameFocusRequest((count) => count + 1);
      return;
    }
    onNext();
  };

  const renderBasicInfo = () => (
    <>
      <h1 ref={headingRef} className={styles.stepTitle} tabIndex={-1}>
        <StepPosition step="basic" />
        Basic information
      </h1>
      <div className={styles.fields}>
        <div className={styles.field}>
          <label htmlFor="wizard-assignment-name">Assignment name</label>
          <Controller
            name="name"
            control={control}
            defaultValue=""
            render={({ field }) => (
              <TextInput
                {...field}
                ref={(element) => {
                  field.ref(element);
                  nameInputRef.current = element;
                }}
                id="wizard-assignment-name"
                aria-required
                value={field.value || ""}
                onChange={(e) => {
                  const value = e.target.value;

                  field.onChange(value);
                  onNameChange(value);
                }}
                placeholder="Assignment name"
                error={nameError || undefined}
              />
            )}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="wizard-assignment-description">Description</label>
          <Controller
            name="description"
            control={control}
            defaultValue=""
            render={({ field }) => (
              <Textarea
                {...field}
                id="wizard-assignment-description"
                value={field.value || ""}
                rows={4}
                placeholder="What is this assignment about?"
              />
            )}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="wizard-due-date">Due date</label>
          <Controller
            name="duedate"
            control={control}
            defaultValue=""
            render={({ field }) => (
              <>
                <DateTimePicker
                  id="wizard-due-date"
                  value={field.value}
                  onChange={(val) => field.onChange(val)}
                />
                <CourseTimezoneNotice value={field.value} />
              </>
            )}
          />
        </div>
      </div>
      <div className={styles.actions}>
        <Button variant="default" leftSection={<Icon name="arrow-left" />} onClick={onBack}>
          Back
        </Button>
        <Button rightSection={<Icon name="arrow-right" />} onClick={handleBasicNext}>
          Next
        </Button>
      </div>
    </>
  );

  const renderTypeSelection = () => (
    <>
      <h1 ref={headingRef} className={styles.stepTitle} tabIndex={-1}>
        <StepPosition step="type" />
        Select assignment type
      </h1>
      <Radio.Group
        value={watch("kind") ?? null}
        onChange={(value) => onTypeSelect(value as KindOfAssignment)}
        label={<VisuallyHidden>Assignment type</VisuallyHidden>}
      >
        <div className={styles.typeCards}>
          {assignmentTypeCards.map((card) => {
            const isSelected = watch("kind") === card.type;

            return (
              <Radio.Card
                key={card.type}
                value={card.type}
                withBorder={false}
                className={classNames(styles.typeCard, {
                  [styles.typeCardSelected]: isSelected
                })}
              >
                <span className={styles.typeIconTile}>
                  <Icon name={card.icon} size={22} />
                </span>
                <span className={styles.typeCardBody}>
                  <span className={styles.typeCardName}>{card.displayName}</span>
                  <span className={styles.typeCardDesc}>{card.description}</span>
                </span>
                {isSelected && (
                  <span className={styles.checkBadge} data-testid="type-check-badge">
                    <Icon name="check" size={13} />
                  </span>
                )}
              </Radio.Card>
            );
          })}
        </div>
      </Radio.Group>
      {watch("kind") && (
        <div className={styles.typeSettings}>
          {watch("kind") === "Regular" && (
            <>
              <h2 className={styles.settingsTitle}>Regular assignment settings</h2>
              <div className={styles.settingsNote}>No additional options</div>
            </>
          )}

          {watch("kind") === "Timed" && (
            <>
              <h2 className={styles.settingsTitle}>Quiz/Exam settings</h2>
              <div className={styles.settingRows}>
                <div className={styles.settingRow}>
                  <Checkbox
                    label="Time limit"
                    checked={watch("time_limit") !== null}
                    onChange={(e) => {
                      if (e.currentTarget.checked) {
                        setValue("time_limit", DEFAULT_TIME_LIMIT_MINUTES);
                      } else {
                        setValue("time_limit", null);
                      }
                    }}
                  />
                  <Controller
                    name="time_limit"
                    control={control}
                    render={({ field }) => (
                      <NumberInput
                        value={field.value ?? ""}
                        onChange={(val) => field.onChange(val === "" ? null : Number(val))}
                        min={5}
                        max={180}
                        suffix=" min"
                        disabled={field.value === null}
                        w={140}
                        aria-label="Time limit in minutes"
                      />
                    )}
                  />
                </div>
                <div className={styles.settingRow}>
                  <span className={styles.controlLabel}>Allow pause</span>
                  <Controller
                    name="nopause"
                    control={control}
                    render={({ field }) => (
                      <SegmentedControl
                        value={String(field.value)}
                        onChange={(value) => field.onChange(value === "true")}
                        data={YES_NO_INVERTED_OPTIONS}
                        size="sm"
                        aria-label="Allow pause"
                      />
                    )}
                  />
                </div>
                <div className={styles.settingRow}>
                  <span className={styles.controlLabel}>Allow feedback</span>
                  <Controller
                    name="nofeedback"
                    control={control}
                    render={({ field }) => (
                      <SegmentedControl
                        value={String(field.value)}
                        onChange={(value) => field.onChange(value === "true")}
                        data={YES_NO_INVERTED_OPTIONS}
                        size="sm"
                        aria-label="Allow feedback"
                      />
                    )}
                  />
                </div>
              </div>
            </>
          )}

          {watch("kind") === "Peer" && (
            <>
              <h2 className={styles.settingsTitle}>Peer instruction settings</h2>
              <div className={styles.settingRows}>
                <div className={styles.settingRow}>
                  <span className={styles.controlLabel}>Show async peer</span>
                  <Controller
                    name="peer_async_visible"
                    control={control}
                    render={({ field }) => (
                      <SegmentedControl
                        value={String(field.value)}
                        onChange={(value) => field.onChange(value === "true")}
                        data={YES_NO_OPTIONS}
                        size="sm"
                        aria-label="Show async peer"
                      />
                    )}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      )}
      <div className={styles.actions}>
        <Button variant="default" leftSection={<Icon name="arrow-left" />} onClick={onBack}>
          Back
        </Button>
        <Button rightSection={<Icon name="arrow-right" />} onClick={onNext}>
          Next
        </Button>
      </div>
    </>
  );

  const renderVisibility = () => (
    <>
      <h1 ref={headingRef} className={styles.stepTitle} tabIndex={-1}>
        <StepPosition step="visibility" />
        Visibility
      </h1>
      <p className={styles.visibilityIntro}>
        Control when this assignment becomes visible to students. You can make it visible
        immediately, schedule it for a future date, or set it to hide automatically.
      </p>
      <VisibilityControl control={control} watch={watch} setValue={setValue} />
      <div className={styles.actions}>
        <Button variant="default" leftSection={<Icon name="arrow-left" />} onClick={onBack}>
          Back
        </Button>
        <Button leftSection={<Icon name="check" />} onClick={onComplete} loading={isCreating}>
          Create assignment
        </Button>
      </div>
    </>
  );

  return (
    <div className={styles.wizard}>
      <div className={classNames(styles.stepper, stepperStyles.stepper)}>
        <Stepper active={WIZARD_STEPS.indexOf(wizardStep)} size="sm" aria-hidden="true">
          {wizardSteps.map((step) => (
            <Stepper.Step key={step.label} label={step.label} />
          ))}
        </Stepper>
      </div>
      <div className={styles.card}>
        <div key={wizardStep} className={styles.stepBody}>
          {wizardStep === "basic" && renderBasicInfo()}
          {wizardStep === "type" && renderTypeSelection()}
          {wizardStep === "visibility" && renderVisibility()}
        </div>
      </div>
    </div>
  );
};

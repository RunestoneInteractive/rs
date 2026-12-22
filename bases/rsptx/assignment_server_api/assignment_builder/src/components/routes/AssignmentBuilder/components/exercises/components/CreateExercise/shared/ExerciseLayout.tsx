import { Button, Stepper, Text, Tooltip } from "@mantine/core";
import { modals } from "@mantine/modals";
import { ReactNode, useEffect, useMemo, createContext, useContext, useRef } from "react";

import { ExerciseStepWrapper } from "@/components/routes/AssignmentBuilder/components/exercises/components/CreateExercise/shared/ExerciseStepWrapper";
import { announce } from "@/components/ui/Announcer";
import { ExerciseTypeTag } from "@/components/ui/ExerciseTypeTag";
import { Icon } from "@/components/ui/Icon";
import { inactiveButtonProps } from "@/components/ui/inactiveButtonProps";
import { useFullscreen } from "@/hooks/useFullscreen";

import { getStepConfig } from "../config/stepConfigs";
import { ValidationState } from "../hooks/useStepValidation";

import styles from "./ExerciseLayout.module.css";
import { ValidationMessage } from "./ValidationMessage";

interface ValidationContextType {
  shouldShowValidation: boolean;
}

const ValidationContext = createContext<ValidationContextType>({
  shouldShowValidation: false
});

export const useValidation = () => useContext(ValidationContext);

interface ExerciseLayoutProps {
  title: string;
  exerciseType: string;
  isEdit: boolean;
  steps: { label: string }[];
  activeStep: number;
  isCurrentStepValid: () => boolean;
  isSaving: boolean;
  isDirty?: boolean;
  stepsValidity: Record<number, boolean>;
  onCancel: () => void;
  onBack: () => void;
  onNext: () => void;
  onSave: () => void;
  onStepSelect: (index: number) => void;
  children: ReactNode;
  validation?: ValidationState;
  headerExtra?: ReactNode;
}

// A step titled "Create question" is just "Question" while editing.
const editStepTitle = (title: string) =>
  title.replace(/^Create (.)/, (_, first: string) => first.toUpperCase());

export const ExerciseLayout = ({
  title,
  exerciseType,
  isEdit,
  steps,
  activeStep,
  isSaving,
  isDirty = false,
  onCancel,
  onBack,
  onNext,
  onSave,
  onStepSelect,
  children,
  validation,
  headerExtra,
  stepsValidity
}: ExerciseLayoutProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const shownStepRef = useRef<number | null>(null);

  // Opening the editor focuses its title and each later step its own heading,
  // so a screen reader says where the instructor is. Focus would otherwise
  // stay on Next, which turns into Save on the last step.
  useEffect(() => {
    if (shownStepRef.current === null) {
      titleRef.current?.focus();
    } else if (shownStepRef.current !== activeStep) {
      (stepHeadingRef.current ?? titleRef.current)?.focus();
    }
    shownStepRef.current = activeStep;
  }, [activeStep]);
  const { isFullscreen, toggleFullscreen, exitFullscreen, isSupported } =
    useFullscreen(containerRef);

  const currentStepConfig = useMemo(
    () => getStepConfig(exerciseType, activeStep),
    [exerciseType, activeStep]
  );

  const validationContextValue = useMemo(
    () => ({
      shouldShowValidation: validation?.isValid === false
    }),
    [validation]
  );

  const blockedReasons = validation && !validation.isValid ? validation.errors : [];
  const isBlocked = blockedReasons.length > 0;
  const blockedMessage = blockedReasons.join(" ");

  // The errors bar is not a live region: it changes as the instructor types.
  // What blocks a step is spoken when they try to leave it instead.
  // The step an attempt to leave was made on. A successful Next shows the next
  // step, whose own errors are not spoken until it too is tried.
  const triedToLeave = useRef<number | null>(null);
  const tryToLeave = (leave: () => void) => {
    if (isBlocked) {
      announce(blockedMessage, "assertive");
      return;
    }
    triedToLeave.current = activeStep;
    leave();
  };

  useEffect(() => {
    const triedOn = triedToLeave.current;

    if (triedOn === null) return;
    triedToLeave.current = null;
    if (triedOn === activeStep && blockedMessage) announce(blockedMessage, "assertive");
  }, [blockedMessage, activeStep]);

  const handleCancel = () => {
    if (isFullscreen) {
      exitFullscreen();
    }
    if (!isDirty) {
      onCancel();
      return;
    }
    modals.openConfirmModal({
      title: "Discard changes?",
      children: <Text size="sm">Your unsaved changes to this exercise will be lost.</Text>,
      labels: { confirm: "Discard", cancel: "Keep editing" },
      confirmProps: { color: "red" },
      onConfirm: onCancel
    });
  };

  const handleSave = () => {
    if (isFullscreen) {
      exitFullscreen();
    }
    onSave();
  };

  const primaryAction =
    activeStep === steps.length - 1 ? (
      <Button
        leftSection={<Icon name="save" size={14} />}
        // Save and Next keep focus while something blocks them; a disabled
        // button would drop focus to the page as it turned disabled.
        onClick={() => !isSaving && tryToLeave(handleSave)}
        {...inactiveButtonProps(isBlocked)}
        loading={isSaving}
      >
        Save
      </Button>
    ) : (
      <Button
        rightSection={<Icon name="chevron-right" size={14} />}
        onClick={() => tryToLeave(onNext)}
        {...inactiveButtonProps(isBlocked)}
      >
        Next
      </Button>
    );

  return (
    <ValidationContext.Provider value={validationContextValue}>
      <div id="exercise-layout" className={styles.root} ref={containerRef}>
        <div className={styles.header}>
          <h2 ref={titleRef} className={styles.title} tabIndex={-1}>
            {isEdit ? `Edit ${title}` : `Create ${title}`}
          </h2>
          <ExerciseTypeTag type={exerciseType} />
          {headerExtra}
          <div className={styles.headerButtons}>
            {isSupported && (
              <Tooltip
                label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                position="bottom"
              >
                <Button
                  variant="subtle"
                  color="gray"
                  onClick={toggleFullscreen}
                  data-tour="fullscreen-btn"
                  aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                >
                  <Icon name={isFullscreen ? "window-minimize" : "window-maximize"} />
                </Button>
              </Tooltip>
            )}
            <Button
              variant="default"
              leftSection={<Icon name="times" size={14} />}
              onClick={handleCancel}
            >
              Cancel
            </Button>
            {activeStep > 0 && (
              <Button
                variant="subtle"
                leftSection={<Icon name="chevron-left" size={14} />}
                onClick={onBack}
              >
                Back
              </Button>
            )}
            <Tooltip
              label={blockedReasons.join(" · ")}
              disabled={!isBlocked}
              position="bottom"
              multiline
              maw={320}
            >
              <span className={styles.nextWrap} data-blocked={isBlocked || undefined}>
                {primaryAction}
              </span>
            </Tooltip>
          </div>
        </div>

        <div className={styles.stepperBar}>
          <Stepper
            active={activeStep}
            onStepClick={(index) =>
              index > activeStep ? tryToLeave(() => onStepSelect(index)) : onStepSelect(index)
            }
            size="xs"
            wrap={false}
            className={styles.stepper}
          >
            {steps.map((step, index) => {
              // An exercise being edited is already complete past the current
              // step. The stepper only draws its check mark before that step,
              // so those steps get a check as their icon.
              const doneAhead = isEdit && index > activeStep && !!stepsValidity?.[index];

              return (
                // The check mark on a finished step and the ring on the current
                // one are visual only; the name and aria-current say the same.
                <Stepper.Step
                  key={index}
                  label={step.label}
                  icon={doneAhead ? <Icon name="check" size={12} /> : undefined}
                  aria-label={
                    index < activeStep || doneAhead ? `${step.label}, completed` : step.label
                  }
                  aria-current={index === activeStep ? "step" : undefined}
                />
              );
            })}
          </Stepper>
        </div>

        <div className={styles.body}>
          {currentStepConfig ? (
            <ExerciseStepWrapper
              headingRef={stepHeadingRef}
              title={isEdit ? editStepTitle(currentStepConfig.title) : currentStepConfig.title}
              description={currentStepConfig.description}
            >
              {children}
            </ExerciseStepWrapper>
          ) : (
            <div className={styles.plainContent}>{children}</div>
          )}
        </div>
        {validation && !validation.isValid && <ValidationMessage errors={validation.errors} />}
      </div>
    </ValidationContext.Provider>
  );
};

import { useAssignmentRouting } from "@components/routes/AssignmentBuilder/hooks/useAssignmentRouting";
import { Button, Card, Group, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import { datasetSelectors } from "@store/dataset/dataset.logic";
import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";

import { Icon } from "@/components/ui/Icon";
import { useRouteHeadingFocus } from "@/hooks/useRouteHeadingFocus";
import { CreateExerciseFormType, ExerciseType, QuestionJSON } from "@/types/exercises";
import { isGeneratedExerciseId } from "@/utils/exercise";
import { buildQuestionJson, mergeQuestionJsonWithDefaults } from "@/utils/questionJson";

import confirmStyles from "./GeneratedNameConfirm.module.css";
import { ExerciseFactory } from "./components/ExerciseFactory";
import { ExerciseTypeSelect } from "./components/ExerciseTypeSelect";
import { ImportQuestionJsonModal } from "./components/ImportQuestionJsonModal";
import styles from "./shared/styles/CreateExercise.module.css";

interface CreateExerciseProps {
  onCancel: () => void;
  onSave: (exercise: CreateExerciseFormType) => Promise<void>;
  resetForm?: boolean;
  onFormReset?: () => void;
  initialData?: Partial<CreateExerciseFormType>;
  isEdit?: boolean;
}

export const CreateExercise = ({
  onCancel,
  onSave,
  resetForm = false,
  onFormReset,
  initialData,
  isEdit = false
}: CreateExerciseProps) => {
  const { exerciseType, updateExerciseType, updateExerciseViewMode } = useAssignmentRouting();
  const languageOptions = useSelector(datasetSelectors.getLanguageOptions);
  // The type picker names the screen; an editor focuses its own title.
  const typeHeadingRef = useRouteHeadingFocus(window.location.pathname);

  // If editing and there's initial data with question_type, use that type
  const [selectedType, setSelectedType] = useState<ExerciseType | null>(
    isEdit && initialData && (initialData.question_type as ExerciseType)
      ? (initialData.question_type as ExerciseType)
      : (exerciseType as ExerciseType | null)
  );

  const [importedData, setImportedData] = useState<Partial<CreateExerciseFormType> | undefined>();
  const [factoryKey, setFactoryKey] = useState(0);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    if (!isEdit) {
      if (exerciseType) {
        setSelectedType(exerciseType as ExerciseType);
      } else {
        setSelectedType(null);
      }
    }
  }, [exerciseType, isEdit]);

  // Reset the form when resetForm is true
  useEffect(() => {
    if (resetForm && onFormReset) {
      setSelectedType(null);
      setImportedData(undefined);
      onFormReset();
    }
  }, [resetForm, onFormReset]);

  const handleTypeSelect = (type: string) => {
    const nextType = type as ExerciseType;

    // Picking a type manually starts a fresh form: drop any previously imported
    // data (which carries its own question_type and field values) and remount the
    // factory so it re-seeds from defaults rather than the stale import.
    setImportedData(undefined);
    setFactoryKey((key) => key + 1);
    setSelectedType(nextType);
    if (!isEdit) {
      updateExerciseType(type);
    }
  };

  const handleCancel = () => {
    if (isEdit) {
      onCancel();
    } else {
      setSelectedType(null);
      updateExerciseViewMode("create");
    }
  };

  const effectiveInitialData = importedData ?? initialData;

  const handleSave = (exercise: CreateExerciseFormType): Promise<void> => {
    if (isEdit || !isGeneratedExerciseId(exercise.name)) {
      return onSave(exercise);
    }

    return new Promise<void>((resolve, reject) => {
      let confirmed = false;
      const resolveWithoutSaving = () => {
        if (!confirmed) {
          resolve();
        }
      };

      modals.openConfirmModal({
        title: "Use generated exercise name?",
        centered: true,
        size: 440,
        radius: "xl",
        closeButtonProps: { "aria-label": "Close generated name confirmation" },
        classNames: {
          content: confirmStyles.modalContent,
          header: confirmStyles.modalHeader,
          title: confirmStyles.accessibleTitle,
          body: confirmStyles.modalBody
        },
        children: (
          <Stack align="center" gap="sm" className={confirmStyles.message}>
            <ThemeIcon
              size={40}
              radius="xl"
              variant="light"
              color="brand"
              className={confirmStyles.icon}
            >
              <Icon name="question-circle" size={16} />
            </ThemeIcon>
            <Title order={3} ta="center" aria-hidden="true">
              Use generated exercise name?
            </Title>
            <Text size="md" ta="center" c="var(--rs-text-muted)" maw={340}>
              The following name was generated automatically:
            </Text>
            <Text size="md" ta="center" maw={340}>
              <strong className={confirmStyles.exerciseName}>{exercise.name}</strong>
            </Text>
            <Text size="md" ta="center" c="var(--rs-text-muted)" maw={340}>
              Once saved, the exercise name cannot be changed.
            </Text>
          </Stack>
        ),
        labels: { confirm: "Use generated name", cancel: "Cancel" },
        cancelProps: { variant: "default" },
        groupProps: { grow: true, gap: "sm", className: confirmStyles.actions },
        onCancel: resolveWithoutSaving,
        onClose: resolveWithoutSaving,
        onConfirm: async () => {
          confirmed = true;
          try {
            await onSave(exercise);
            resolve();
          } catch (error) {
            reject(error);
          }
        }
      });
    });
  };

  // JSON shown in the edit-mode "View / Replace JSON" modal. Derived from the
  // effective data so it reflects an in-session import/replace rather than the
  // stale original exercise.
  const currentJson = useMemo(() => {
    if (!isEdit || !effectiveInitialData) {
      return "";
    }
    try {
      return JSON.stringify(
        JSON.parse(buildQuestionJson(effectiveInitialData as CreateExerciseFormType)),
        null,
        2
      );
    } catch {
      return "";
    }
  }, [isEdit, effectiveInitialData]);

  const handleImportApply = (type: ExerciseType, data: QuestionJSON) => {
    const merged = mergeQuestionJsonWithDefaults(languageOptions, data);
    const next = {
      ...(initialData ?? {}),
      ...merged,
      // A saved exercise keeps its identity even when the rest of its JSON is replaced.
      ...(isEdit && initialData?.name ? { name: initialData.name } : {}),
      question_type: type
    } as Partial<CreateExerciseFormType>;

    setImportedData(next);
    setSelectedType(type);
    setFactoryKey((key) => key + 1);
    if (!isEdit) {
      updateExerciseType(type);
    }
  };

  if (!selectedType) {
    return (
      <>
        <Card withBorder radius="md" padding="lg" className={styles.typePicker}>
          <Group justify="space-between" align="center" mb="md">
            <Title order={2} size="h4" ref={typeHeadingRef} tabIndex={-1}>
              {isEdit ? "Edit exercise type" : "Select exercise type"}
            </Title>
            <Button
              variant="light"
              leftSection={<Icon name="code" size={16} />}
              onClick={() => setImportOpen(true)}
            >
              Paste JSON
            </Button>
          </Group>
          <div className={styles.typeList}>
            <ExerciseTypeSelect selectedType={selectedType} onSelect={handleTypeSelect} />
          </div>
          <Group justify="flex-end" gap="sm" mt="md">
            <Button
              variant="subtle"
              leftSection={<Icon name="times" size={16} />}
              onClick={onCancel}
            >
              Cancel
            </Button>
          </Group>
        </Card>
        <ImportQuestionJsonModal
          opened={importOpen}
          onClose={() => setImportOpen(false)}
          onApply={handleImportApply}
        />
      </>
    );
  }

  return (
    <Stack gap="sm" className={styles.formStack}>
      {isEdit && (
        <Group justify="flex-end">
          <Button
            variant="light"
            leftSection={<Icon name="code" size={16} />}
            onClick={() => setImportOpen(true)}
          >
            View / Replace JSON
          </Button>
        </Group>
      )}
      <ExerciseFactory
        key={factoryKey}
        type={selectedType}
        onCancel={handleCancel}
        onSave={handleSave}
        resetForm={resetForm}
        onFormReset={onFormReset}
        initialData={effectiveInitialData}
        isEdit={isEdit}
      />
      <ImportQuestionJsonModal
        opened={importOpen}
        onClose={() => setImportOpen(false)}
        onApply={handleImportApply}
        lockedType={isEdit ? selectedType : undefined}
        initialJson={isEdit ? currentJson : undefined}
      />
    </Stack>
  );
};

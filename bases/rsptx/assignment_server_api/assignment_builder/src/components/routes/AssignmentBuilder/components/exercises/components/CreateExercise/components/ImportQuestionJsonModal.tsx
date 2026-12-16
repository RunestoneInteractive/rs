import { Button, Group, Modal, Stack, Textarea } from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Pickers";
import { useExerciseTypes } from "@/hooks/useExerciseTypes";
import { ExerciseType, QuestionJSON, supportedExerciseTypes } from "@/types/exercises";
import { parseQuestionJsonInput, validateQuestionJsonForType } from "@/utils/importQuestionJson";

interface ImportQuestionJsonModalProps {
  opened: boolean;
  onClose: () => void;
  onApply: (type: ExerciseType, data: QuestionJSON) => void;
  lockedType?: ExerciseType;
  initialJson?: string;
}

export const ImportQuestionJsonModal = ({
  opened,
  onClose,
  onApply,
  lockedType,
  initialJson
}: ImportQuestionJsonModalProps) => {
  const exerciseTypes = useExerciseTypes();

  const typeOptions = useMemo(
    () =>
      exerciseTypes
        .filter((type) => supportedExerciseTypes.includes(type.value as ExerciseType))
        .map((type) => ({ value: type.value, label: type.label })),
    [exerciseTypes]
  );

  const [selectedType, setSelectedType] = useState<ExerciseType | null>(lockedType ?? null);
  const [jsonText, setJsonText] = useState(initialJson ?? "");
  // Each error is shown under the field it is about, which is marked invalid
  // and takes focus, so a screen reader reads the error with the field.
  const [typeError, setTypeError] = useState<string | null>(null);
  const [jsonErrors, setJsonErrors] = useState<string[]>([]);
  const typeRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (opened) {
      setSelectedType(lockedType ?? null);
      setJsonText(initialJson ?? "");
      setTypeError(null);
      setJsonErrors([]);
    }
  }, [opened, lockedType, initialJson]);

  const showJsonErrors = (errors: string[]) => {
    setTypeError(null);
    setJsonErrors(errors);
    jsonRef.current?.focus();
  };

  const handleApply = () => {
    if (!selectedType) {
      setJsonErrors([]);
      setTypeError("Select a question type first.");
      typeRef.current?.focus();
      return;
    }

    const { data, error } = parseQuestionJsonInput(jsonText);

    if (error || !data) {
      showJsonErrors([error ?? "The JSON could not be parsed."]);
      return;
    }

    const validationErrors = validateQuestionJsonForType(selectedType, data);

    if (validationErrors.length > 0) {
      showJsonErrors(validationErrors);
      return;
    }

    onApply(selectedType, data);
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={lockedType ? "View or replace question JSON" : "Paste question JSON"}
      closeButtonProps={{ "aria-label": "Close question JSON dialog" }}
      size="lg"
      centered
    >
      <Stack gap="md">
        {!lockedType && (
          <Select
            label="Question type"
            placeholder="Select a question type"
            data={typeOptions}
            value={selectedType}
            onChange={(value) => {
              setSelectedType(value as ExerciseType | null);
              setTypeError(null);
            }}
            allowDeselect={false}
            ref={typeRef}
            error={typeError}
          />
        )}

        <Textarea
          label="Question JSON"
          value={jsonText}
          onChange={(event) => setJsonText(event.currentTarget.value)}
          placeholder='{ "statement": "...", "optionList": [ ... ] }'
          rows={12}
          styles={{ input: { fontFamily: "var(--rs-font-mono, monospace)" } }}
          ref={jsonRef}
          error={jsonErrors.length > 0 ? jsonErrors.join(" ") : null}
        />

        <Group justify="flex-end" gap="sm">
          <Button variant="subtle" leftSection={<Icon name="times" size={14} />} onClick={onClose}>
            Cancel
          </Button>
          <Button leftSection={<Icon name="check" size={14} />} onClick={handleApply}>
            Apply
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};

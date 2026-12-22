import { Loader } from "@components/ui/Loader";
import { Center } from "@mantine/core";
import { assignmentActions } from "@store/assignment/assignment.logic";
import {
  useBulkRemoveAssignmentsMutation,
  useBulkUpdateAssignmentsMutation,
  useCreateAssignmentMutation,
  useDuplicateAssignmentMutation,
  useGetAssignmentsQuery,
  useRemoveAssignmentMutation,
  useUpdateAssignmentMutation
} from "@store/assignment/assignment.logic.api";
import {
  useGetAutoGradeOptionsQuery,
  useGetLanguageOptionsQuery,
  useGetQuestionTypeOptionsQuery,
  useGetWhichToGradeOptionsQuery
} from "@store/dataset/dataset.logic.api";
import { useGetAvailableReadingsQuery } from "@store/readings/readings.logic.api";
import sortBy from "lodash/sortBy";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useDispatch } from "react-redux";

import { useExerciseTypes } from "@/hooks/useExerciseTypes";
import { useSelectedAssignment } from "@/hooks/useSelectedAssignment";
import { Assignment, CreateAssignmentPayload } from "@/types/assignment";

import styles from "./AssignmentBuilder.module.css";
import {
  saveBulkEnforceDue,
  saveBulkVisibility,
  saveEnforceDue,
  saveVisibility
} from "./assignmentMutationHandlers";
import { ErrorState } from "./components/ErrorState/ErrorState";
import { AssignmentEdit } from "./components/edit/AssignmentEdit";
import { ImportAssignmentModal } from "./components/importAssignment/ImportAssignmentModal";
import { AssignmentList } from "./components/list/AssignmentList";
import { AssignmentWizard } from "./components/wizard/AssignmentWizard";
import { defaultAssignment } from "./defaultAssignment";
import { useAssignmentForm } from "./hooks/useAssignmentForm";
import {
  EditTab,
  ExerciseViewMode,
  useAssignmentRouting,
  WizardStep
} from "./hooks/useAssignmentRouting";
import { useAssignmentState } from "./hooks/useAssignmentState";
import { omitInvalidName, useNameValidation } from "./hooks/useNameValidation";

// Each names its screen in the browser tab, matching the screen's heading.
const WIZARD_STEP_TITLES: Record<WizardStep, string> = {
  basic: "Basic information",
  type: "Select assignment type",
  visibility: "Visibility"
};
const EDIT_TAB_TITLES: Record<EditTab, string> = {
  basic: "Basic info",
  readings: "Readings",
  exercises: "Exercises"
};
const EXERCISE_SCREEN_TITLES: Record<Exclude<ExerciseViewMode, "list">, string> = {
  browse: "Choose from book",
  search: "Search exercises",
  create: "New exercise",
  edit: "Edit exercise"
};

export const AssignmentBuilder = () => {
  const dispatch = useDispatch();
  const [importModalVisible, setImportModalVisible] = useState(false);
  const { isLoading, isError, data: assignments = [] } = useGetAssignmentsQuery();
  const [createAssignment, { isLoading: isCreating }] = useCreateAssignmentMutation();
  const [updateAssignment] = useUpdateAssignmentMutation();
  const [removeAssignment] = useRemoveAssignmentMutation();
  const [duplicateAssignment] = useDuplicateAssignmentMutation();
  const [bulkUpdateAssignments] = useBulkUpdateAssignmentsMutation();
  const [bulkRemoveAssignments] = useBulkRemoveAssignmentsMutation();

  // Load all required data

  useGetAutoGradeOptionsQuery();
  useGetWhichToGradeOptionsQuery();
  useGetLanguageOptionsQuery();
  useGetQuestionTypeOptionsQuery();
  useGetAvailableReadingsQuery({
    skipreading: false,
    from_source_only: false,
    pages_only: false
  });

  // Routing management
  const {
    mode,
    selectedAssignmentId,
    wizardStep,
    activeTab,
    exerciseViewMode,
    exerciseType,
    navigateToList,
    navigateToCreate,
    navigateToEdit,
    updateWizardStep,
    updateEditTab
  } = useAssignmentRouting();

  // Get selected assignment from routing
  const { selectedAssignment, updateAssignment: updateSelectedAssignment } =
    useSelectedAssignment();

  // Update selected assignment ID in store when route changes
  useEffect(() => {
    if (selectedAssignmentId && selectedAssignmentId !== selectedAssignment?.id?.toString()) {
      dispatch(assignmentActions.setSelectedAssignmentId(parseInt(selectedAssignmentId, 10)));
    }
  }, [selectedAssignmentId, selectedAssignment?.id, dispatch]);

  const exerciseTypes = useExerciseTypes();
  const exerciseTypeLabel = exerciseTypes.find((type) => type.value === exerciseType)?.label;
  const editScreenTitle =
    activeTab === "exercises" && exerciseViewMode !== "list"
      ? exerciseViewMode === "create" && exerciseTypeLabel
        ? `New ${exerciseTypeLabel} exercise`
        : EXERCISE_SCREEN_TITLES[exerciseViewMode]
      : EDIT_TAB_TITLES[activeTab];
  const screenTitle =
    mode === "create"
      ? `New assignment: ${WIZARD_STEP_TITLES[wizardStep]}`
      : mode === "edit"
        ? `${selectedAssignment?.name || "Edit assignment"}: ${editScreenTitle}`
        : "Assignments";

  // The server's page title is shared by every screen of this app, so each
  // builder screen names itself in the browser tab.
  useEffect(() => {
    const previousTitle = document.title;

    document.title = `${screenTitle} — Assignment builder`;
    return () => {
      document.title = previousTitle;
    };
  }, [screenTitle]);

  // An assignment being edited may keep its own name, so only the others count
  // as duplicates.
  const otherAssignments = useMemo(
    () =>
      mode === "edit" ? assignments.filter((a) => a.id !== selectedAssignment?.id) : assignments,
    [mode, assignments, selectedAssignment?.id]
  );

  const handleAssignmentUpdate = useCallback(
    (values: Partial<Assignment>) =>
      updateSelectedAssignment(omitInvalidName(values, otherAssignments)),
    [otherAssignments, updateSelectedAssignment]
  );

  // Custom hooks for state management
  const { globalFilter, setGlobalFilter, isCollapsed, setIsCollapsed, handleTypeSelect } =
    useAssignmentState();

  // Form management
  const { control, watch, setValue, reset, getValues, handleNameChange } = useAssignmentForm({
    selectedAssignment: selectedAssignment || null,
    mode,
    onAssignmentUpdate: handleAssignmentUpdate
  });

  // Name validation
  const { nameError, canProceed, showNameError } = useNameValidation({
    assignments: otherAssignments,
    watch
  });

  // Event handlers
  const handleCreateNew = () => {
    navigateToCreate("basic");
    reset(defaultAssignment as unknown as Assignment);
  };

  const handleEdit = useCallback(
    (assignment: Assignment) => {
      dispatch(assignmentActions.setSelectedAssignmentId(assignment.id));
      navigateToEdit(assignment.id.toString(), "basic");
    },
    [dispatch, navigateToEdit]
  );

  const handleDuplicate = useCallback(
    async (assignment: Assignment) => {
      await duplicateAssignment(assignment.id);
    },
    [duplicateAssignment]
  );

  const handleEnforceDueChange = useCallback(
    async (assignment: Assignment, enforce_due: boolean) => {
      await saveEnforceDue(updateAssignment, assignment, enforce_due);
    },
    [updateAssignment]
  );

  const handleVisibilityChange = useCallback(
    async (
      assignment: Assignment,
      data: { visible: boolean; visible_on: string | null; hidden_on: string | null }
    ) => {
      await saveVisibility(updateAssignment, assignment, data);
    },
    [updateAssignment]
  );

  const handleBulkVisibilityChange = useCallback(
    async (
      targets: Assignment[],
      data: { visible: boolean; visible_on: string | null; hidden_on: string | null }
    ) => {
      await saveBulkVisibility(bulkUpdateAssignments, targets, data);
    },
    [bulkUpdateAssignments]
  );

  const handleBulkEnforceDueChange = useCallback(
    async (targets: Assignment[], enforce_due: boolean) => {
      await saveBulkEnforceDue(bulkUpdateAssignments, targets, enforce_due);
    },
    [bulkUpdateAssignments]
  );

  const handleBulkRemove = useCallback(
    async (targets: Assignment[]) => {
      if (targets.length === 0) {
        return;
      }
      await bulkRemoveAssignments(targets);
    },
    [bulkRemoveAssignments]
  );

  const handleWizardComplete = async () => {
    const formValues = getValues();
    const payload: CreateAssignmentPayload = {
      name: formValues.name,
      description: formValues.description,
      duedate: formValues.duedate,
      points: 0,
      kind: formValues.kind || "Regular",
      time_limit: formValues.time_limit,
      nofeedback: formValues.nofeedback,
      nopause: formValues.nopause,
      peer_async_visible: formValues.peer_async_visible,
      visible: formValues.visible,
      visible_on: formValues.visible_on || null,
      hidden_on: formValues.hidden_on || null,
      released: true,
      enforce_due: formValues.enforce_due || false,
      blind_grading: false
    };
    const response = await createAssignment(payload)
      .unwrap()
      .catch(() => null);

    if (!response) {
      return;
    }

    navigateToEdit(response.detail.id.toString());
  };
  const onRemove = useCallback(
    async (assignment: Assignment) => {
      removeAssignment(assignment);
    },
    [removeAssignment]
  );

  if (isLoading && mode !== "list") {
    return (
      <Center h="100%">
        <Loader />
      </Center>
    );
  }

  if (isError) {
    return <ErrorState title="Couldn't load assignments" message="Refresh the page." />;
  }

  return (
    <div className={styles.root}>
      {mode === "list" && (
        <AssignmentList
          assignments={sortBy(assignments, (x) => x.id)}
          loading={isLoading}
          globalFilter={globalFilter}
          setGlobalFilter={setGlobalFilter}
          onCreateNew={handleCreateNew}
          onEdit={handleEdit}
          onDuplicate={handleDuplicate}
          onEnforceDueChange={handleEnforceDueChange}
          onImport={() => setImportModalVisible(true)}
          onVisibilityChange={handleVisibilityChange}
          onRemove={onRemove}
          onBulkVisibilityChange={handleBulkVisibilityChange}
          onBulkEnforceDueChange={handleBulkEnforceDueChange}
          onBulkRemove={handleBulkRemove}
        />
      )}
      <ImportAssignmentModal
        visible={importModalVisible}
        onHide={() => setImportModalVisible(false)}
      />
      {mode === "create" && (
        <AssignmentWizard
          control={control}
          wizardStep={wizardStep}
          nameError={nameError}
          canProceed={canProceed}
          onShowNameError={showNameError}
          isCreating={isCreating}
          onBack={() => {
            if (wizardStep === "visibility") {
              updateWizardStep("type");
            } else if (wizardStep === "type") {
              updateWizardStep("basic");
            } else {
              navigateToList();
            }
          }}
          onNext={() => {
            if (wizardStep === "basic") {
              updateWizardStep("type");
            } else if (wizardStep === "type") {
              updateWizardStep("visibility");
            }
          }}
          onComplete={handleWizardComplete}
          onNameChange={handleNameChange}
          onTypeSelect={(type) => handleTypeSelect(type, setValue)}
          watch={watch}
          setValue={setValue}
        />
      )}
      {mode === "edit" && (
        <AssignmentEdit
          control={control}
          selectedAssignment={selectedAssignment || null}
          isCollapsed={isCollapsed}
          activeTab={activeTab}
          onCollapse={() => setIsCollapsed(!isCollapsed)}
          onBack={() => navigateToList()}
          onTabChange={updateEditTab}
          nameError={nameError}
          onTypeSelect={(type) => handleTypeSelect(type, setValue)}
          watch={watch}
          setValue={setValue}
        />
      )}
    </div>
  );
};

import {
  Alert,
  Button,
  Checkbox,
  Group,
  Loader,
  NumberInput,
  Paper,
  Table,
  Text,
  Title,
  VisuallyHidden
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { useGetAssignmentsQuery } from "@store/assignment/assignment.logic.api";
import {
  Accommodation,
  useDeleteAccommodationMutation,
  useGetAccommodationsQuery,
  useUpsertAccommodationMutation
} from "@store/grader/grader.logic.api";
import { useEffect, useMemo, useRef, useState } from "react";

import { StudentMultiSelect } from "@/components/routes/Grader/components/StudentMultiSelect";
import { Select } from "@/components/ui/Pickers";
import { inactiveButtonProps } from "@/components/ui/inactiveButtonProps";
import { notify } from "@/components/ui/notify";
import { useRouteHeadingFocus } from "@/hooks/useRouteHeadingFocus";
import { pickerClearButtonProps } from "@/theme/mantineTheme";

import styles from "./Accommodations.module.css";

const PAGE_TITLE = "Manage accommodations";
const NO_STUDENT_ERROR = "Select at least one student.";

const formatSetting = (value: number | null | undefined, suffix: string) =>
  value == null ? "—" : `${value}${suffix}`;

// Where an accommodation applies, as it reads within a sentence.
const appliesTo = (accommodation: Accommodation) =>
  accommodation.assignment_id == null ? "every assignment" : accommodation.assignment_id;

export const Accommodations = () => {
  const headingRef = useRouteHeadingFocus(window.location.pathname);
  const [selectedSids, setSelectedSids] = useState<string[]>([]);
  const [studentError, setStudentError] = useState<string | null>(null);
  const [assignmentId, setAssignmentId] = useState<string | null>(null);
  const [extraDays, setExtraDays] = useState<number | null>(0);
  const [timeMultiplier, setTimeMultiplier] = useState<number | null>(1);
  const [visible, setVisible] = useState(false);
  const [allowLink, setAllowLink] = useState(false);
  const [deletingRowId, setDeletingRowId] = useState<number | null>(null);
  // After a delete: the deleted row, and the row whose Delete button takes
  // focus once the deleted one has left the table (null for the heading).
  const [focusAfterDelete, setFocusAfterDelete] = useState<{
    deleted: number;
    next: number | null;
  } | null>(null);
  const deleteButtons = useRef(new Map<number, HTMLButtonElement>());
  const tableHeadingRef = useRef<HTMLHeadingElement>(null);

  const { data: assignments = [], isLoading: assignmentsLoading } = useGetAssignmentsQuery();
  const {
    data: accommodationsData,
    isLoading: accommodationsLoading,
    isError: accommodationsError
  } = useGetAccommodationsQuery();
  const [upsertAccommodation, { isLoading: isSaving }] = useUpsertAccommodationMutation();
  const [deleteAccommodation] = useDeleteAccommodationMutation();

  const assignmentOptions = useMemo(
    () => assignments.map(({ id, name }) => ({ value: String(id), label: name })),
    [assignments]
  );
  const accommodations = useMemo(
    () => accommodationsData?.accommodations ?? [],
    [accommodationsData]
  );

  // The server's page title is shared by every screen of this app, so this
  // page names itself in the browser tab.
  useEffect(() => {
    const previousTitle = document.title;

    document.title = `${PAGE_TITLE} — Runestone Academy`;
    return () => {
      document.title = previousTitle;
    };
  }, []);

  // A deleted row takes its Delete button with it. Once it has left the
  // table, focus goes to the Delete button of the row after it, or the row
  // before it, or to the table's heading when no row is left.
  useEffect(() => {
    if (!focusAfterDelete) return;
    if (accommodations.some(({ row_id }) => row_id === focusAfterDelete.deleted)) return;

    const next =
      focusAfterDelete.next === null ? null : deleteButtons.current.get(focusAfterDelete.next);

    (next ?? tableHeadingRef.current)?.focus();
    setFocusAfterDelete(null);
  }, [accommodations, focusAfterDelete]);

  const selectStudents = (sids: string[]) => {
    setSelectedSids(sids);
    if (sids.length > 0) setStudentError(null);
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (selectedSids.length === 0) {
      setStudentError(NO_STUDENT_ERROR);
      return;
    }

    try {
      await upsertAccommodation({
        sids: selectedSids,
        assignment_id: assignmentId == null ? null : Number(assignmentId),
        duedate: extraDays,
        time_limit: timeMultiplier,
        visible,
        allowLink
      }).unwrap();
      setSelectedSids([]);
      notify.success("Accommodation saved");
    } catch {
      notify.error("Couldn't save the accommodation. Try again.");
    }
  };

  const handleDelete = async (accommodation: Accommodation) => {
    const index = accommodations.findIndex(({ row_id }) => row_id === accommodation.row_id);
    const neighbor = accommodations[index + 1] ?? accommodations[index - 1] ?? null;

    setDeletingRowId(accommodation.row_id);
    try {
      await deleteAccommodation(accommodation.row_id).unwrap();
      setFocusAfterDelete({ deleted: accommodation.row_id, next: neighbor?.row_id ?? null });
      notify.success("Accommodation deleted");
    } catch {
      notify.error("Couldn't delete the accommodation. Try again.");
    } finally {
      setDeletingRowId(null);
    }
  };

  const confirmDelete = (accommodation: Accommodation) => {
    if (deletingRowId !== null) return;
    modals.openConfirmModal({
      title: "Delete accommodation",
      children: (
        <Text size="sm">
          Delete the accommodation for {accommodation.sid} on {appliesTo(accommodation)}? This
          can&apos;t be undone.
        </Text>
      ),
      labels: { confirm: "Delete", cancel: "Cancel" },
      confirmProps: { color: "red" },
      onConfirm: () => handleDelete(accommodation)
    });
  };

  return (
    <section className={styles.page} aria-labelledby="accommodations-heading">
      <header>
        <Title
          id="accommodations-heading"
          order={1}
          ref={headingRef}
          className={styles.heading}
          tabIndex={-1}
        >
          {PAGE_TITLE}
        </Title>
        <Text className={styles.intro}>
          Give selected students extra time, a deadline extension, or access to a hidden assignment.
        </Text>
      </header>

      <Paper withBorder p="lg">
        <div className={styles.formGrid}>
          <StudentMultiSelect
            selected={selectedSids}
            onChange={selectStudents}
            label="Students"
            height={260}
            error={studentError}
          />
          <div className={styles.settings}>
            <Select
              label="Assignment"
              description="Leave blank to apply to every assignment."
              placeholder="All assignments"
              data={assignmentOptions}
              value={assignmentId}
              onChange={setAssignmentId}
              searchable
              clearable
              clearButtonProps={pickerClearButtonProps("Clear assignment")}
              disabled={assignmentsLoading}
            />
            <div className={styles.numberFields}>
              <NumberInput
                label="Extend deadline by (days)"
                value={extraDays ?? ""}
                onChange={(value) => setExtraDays(typeof value === "number" ? value : null)}
                min={0}
                allowDecimal={false}
              />
              <NumberInput
                label="Time-limit multiplier"
                value={timeMultiplier ?? ""}
                onChange={(value) => setTimeMultiplier(typeof value === "number" ? value : null)}
                min={0}
                step={0.5}
                decimalScale={2}
              />
            </div>
            <Group gap="lg">
              <Checkbox
                checked={visible}
                onChange={(event) => setVisible(event.currentTarget.checked)}
                label="Make visible"
              />
              <Checkbox
                checked={allowLink}
                onChange={(event) => setAllowLink(event.currentTarget.checked)}
                label="Allow direct link"
              />
            </Group>
            {/* Not disabled without a student, so pressing it can say one is
                needed, and not while saving, which would drop focus. */}
            <Button
              onClick={handleSave}
              leftSection={isSaving ? <Loader size={14} /> : undefined}
              {...inactiveButtonProps(isSaving)}
            >
              Save accommodation
            </Button>
          </div>
        </div>
      </Paper>

      <div>
        <Title order={2} ref={tableHeadingRef} tabIndex={-1}>
          Current accommodations
        </Title>
        {accommodationsError ? (
          <Alert color="red" mt="md">
            Couldn&apos;t load accommodations. Refresh the page to try again.
          </Alert>
        ) : accommodationsLoading ? (
          <Group justify="center" p="xl">
            <Loader size="sm" />
          </Group>
        ) : accommodations.length === 0 ? (
          <Paper withBorder mt="md" className={styles.empty}>
            No accommodations have been configured.
          </Paper>
        ) : (
          <Paper withBorder mt="md" className={styles.tableWrap}>
            <Table highlightOnHover verticalSpacing="sm" aria-label="Current accommodations">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Student</Table.Th>
                  <Table.Th>Assignment</Table.Th>
                  <Table.Th>Extra days</Table.Th>
                  <Table.Th>Time multiplier</Table.Th>
                  <Table.Th>Visible</Table.Th>
                  <Table.Th>Direct link</Table.Th>
                  <Table.Th aria-label="Actions" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {accommodations.map((accommodation) => (
                  <Table.Tr key={accommodation.row_id}>
                    <Table.Td>{accommodation.sid}</Table.Td>
                    <Table.Td>
                      {accommodation.assignment_id == null
                        ? "All assignments"
                        : accommodation.assignment_id}
                    </Table.Td>
                    <Table.Td>{formatSetting(accommodation.duedate, "")}</Table.Td>
                    <Table.Td>{formatSetting(accommodation.time_limit, "×")}</Table.Td>
                    <Table.Td>{accommodation.visible ? "Yes" : "No"}</Table.Td>
                    <Table.Td>{accommodation.allowLink ? "Yes" : "No"}</Table.Td>
                    <Table.Td>
                      <Button
                        ref={(button) => {
                          if (button) deleteButtons.current.set(accommodation.row_id, button);
                          else deleteButtons.current.delete(accommodation.row_id);
                        }}
                        color="red"
                        variant="subtle"
                        size="xs"
                        leftSection={
                          deletingRowId === accommodation.row_id ? <Loader size={12} /> : undefined
                        }
                        {...inactiveButtonProps(deletingRowId !== null)}
                        onClick={() => confirmDelete(accommodation)}
                      >
                        Delete
                        <VisuallyHidden>
                          {" "}
                          accommodation for {accommodation.sid} on {appliesTo(accommodation)}
                        </VisuallyHidden>
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Paper>
        )}
      </div>
    </section>
  );
};

export default Accommodations;

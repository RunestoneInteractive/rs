import { SearchInput } from "@components/ui/SearchInput";
import { TreeTable, TreeTableColumn } from "@components/ui/TreeTable";
import { inactiveButtonProps } from "@components/ui/inactiveButtonProps";
import {
  Badge,
  Button,
  Group,
  Modal,
  Stack,
  Switch,
  Text,
  Tooltip,
  VisuallyHidden
} from "@mantine/core";
import {
  useImportAssignmentMutation,
  useImportCourseAssignmentsMutation,
  useShareableTreeQuery
} from "@store/assignment/assignment.logic.api";
import debounce from "lodash/debounce";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useSearchAnnouncement } from "@/hooks/useSearchAnnouncement";
import { ShareableTreeAssignment, ShareableTreeCourse } from "@/types/assignmentSharing";
import { SelectedKey, TreeNode } from "@/types/treeNode";

import styles from "./ImportAssignmentModal.module.css";
import { ImportPreviewPanel } from "./ImportPreviewPanel";

const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 25;

interface ImportAssignmentModalProps {
  visible: boolean;
  onHide: () => void;
}

/** Node keys are namespaced so a course and an assignment can share an id. */
const courseKey = (course: ShareableTreeCourse) => `course:${course.id}`;
const assignmentKey = (assignment: ShareableTreeAssignment) => `assignment:${assignment.id}`;

/** Whether an import would take this assignment: one already here is skipped. */
const canImport = (assignment: ShareableTreeAssignment) => !assignment.already_imported;

/**
 * An assignment already in this course, and a course with nothing left to
 * take, have no checkbox: checking one would do nothing.
 */
export const buildTree = (courses: ShareableTreeCourse[]): TreeNode[] =>
  courses.map((course) => ({
    key: courseKey(course),
    label: course.course_name,
    data: course,
    disabled: !course.assignments.some(canImport),
    children: course.assignments.map((assignment) => ({
      key: assignmentKey(assignment),
      label: assignment.name,
      data: assignment,
      disabled: !canImport(assignment)
    }))
  }));

/**
 * Roll a set of checked assignment ids up into TreeTable's selection map.
 *
 * A course is checked when every assignment under it that can be imported is,
 * and partially checked when only some are -- the same contract
 * `getSelectedKeys` provides for the exercise picker, which is what makes the
 * two trees behave alike. Assignments already in this course don't count, or a
 * course holding one could never be checked, nor unchecked with a click.
 */
export const buildSelectionKeys = (
  courses: ShareableTreeCourse[],
  selectedIds: Set<number>
): Record<string, SelectedKey> => {
  const keys: Record<string, SelectedKey> = {};

  for (const course of courses) {
    let checkedCount = 0;

    for (const assignment of course.assignments) {
      const checked = selectedIds.has(assignment.id);

      keys[assignmentKey(assignment)] = { checked, partialChecked: false };
      if (checked) {
        checkedCount += 1;
      }
    }

    const total = course.assignments.filter(canImport).length;

    keys[courseKey(course)] = {
      checked: total > 0 && checkedCount === total,
      partialChecked: checkedCount > 0 && checkedCount < total
    };
  }
  return keys;
};

const isCourseNode = (node: TreeNode) => String(node.key).startsWith("course:");

const assignmentsUnder = (node: TreeNode): ShareableTreeAssignment[] =>
  isCourseNode(node)
    ? (node.data as ShareableTreeCourse).assignments
    : [node.data as ShareableTreeAssignment];

/**
 * Browse and import assignments other courses share.
 *
 * A tree of courses rather than a flat list of assignments: the question an
 * instructor arrives with is "what does that course use", and taking a whole
 * course at once is the common case. Checking a course takes all of it;
 * expanding one lets you take part. The shape deliberately matches the exercise
 * picker, down to the shared TreeTable.
 */
export const ImportAssignmentModal = ({ visible, onHide }: ImportAssignmentModalProps) => {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [useBaseCourse, setUseBaseCourse] = useState(false);
  const [onlyMyCourses, setOnlyMyCourses] = useState(false);
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [previewId, setPreviewId] = useState<number | null>(null);
  // The results are announced only once the instructor changes them, not when
  // the dialog first fills.
  const [resultsChanged, setResultsChanged] = useState(false);

  const { data, isFetching } = useShareableTreeQuery(
    {
      search: debouncedSearch,
      use_base_course: useBaseCourse,
      only_my_courses: onlyMyCourses,
      page,
      limit: PAGE_SIZE
    },
    // The modal stays mounted so it can animate; don't search until it opens.
    { skip: !visible }
  );

  const [importAssignment, { isLoading: isImportingOne }] = useImportAssignmentMutation();
  const [importCourse, { isLoading: isImportingCourse }] = useImportCourseAssignmentsMutation();

  const courses = useMemo(() => data?.courses ?? [], [data]);
  const tree = useMemo(() => buildTree(courses), [courses]);
  const selectionKeys = useMemo(
    () => buildSelectionKeys(courses, selectedIds),
    [courses, selectedIds]
  );

  const debouncedSetSearch = useRef(
    debounce((value: string) => {
      setDebouncedSearch(value);
      setPage(0);
    }, SEARCH_DEBOUNCE_MS)
  ).current;

  useEffect(() => () => debouncedSetSearch.cancel(), [debouncedSetSearch]);

  const handleSearchChange = useCallback(
    (value: string) => {
      setSearch(value);
      setResultsChanged(true);
      debouncedSetSearch(value);
    },
    [debouncedSetSearch]
  );

  const changePage = (nextPage: number) => {
    setPage(nextPage);
    setResultsChanged(true);
  };

  const handleClose = useCallback(() => {
    setSelectedIds(new Set());
    setPreviewId(null);
    setResultsChanged(false);
    onHide();
  }, [onHide]);

  // Only ever selects what can actually be taken. An assignment already in the
  // course would be skipped by the import anyway, so checking it would promise
  // something the count then contradicts.
  const selectableUnder = useCallback(
    (node: TreeNode) => assignmentsUnder(node).filter(canImport),
    []
  );

  const handleSelect = useCallback(
    (node: TreeNode) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);

        for (const assignment of selectableUnder(node)) {
          next.add(assignment.id);
        }
        return next;
      });
    },
    [selectableUnder]
  );

  const handleUnselect = useCallback((node: TreeNode) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);

      for (const assignment of assignmentsUnder(node)) {
        next.delete(assignment.id);
      }
      return next;
    });
  }, []);

  /**
   * Import the selection, one course at a time where a whole course is checked.
   *
   * A fully checked course goes through the bulk endpoint rather than N single
   * imports: it is one request, and it picks up anything added to that course
   * since the tree was loaded.
   */
  const handleImport = useCallback(async () => {
    const wholeCourses = courses.filter(
      (course) =>
        course.assignments.length > 0 &&
        course.assignments.every((a) => a.already_imported || selectedIds.has(a.id)) &&
        course.assignments.some((a) => selectedIds.has(a.id))
    );
    const wholeCourseIds = new Set(wholeCourses.map((c) => c.id));
    const individual = courses
      .filter((course) => !wholeCourseIds.has(course.id))
      .flatMap((course) => course.assignments)
      .filter((a) => selectedIds.has(a.id));

    let failed = false;

    for (const course of wholeCourses) {
      const result = await importCourse(course.id)
        .unwrap()
        .catch(() => null);

      failed = failed || !result;
    }
    for (const assignment of individual) {
      const result = await importAssignment(assignment.id)
        .unwrap()
        .catch(() => null);

      failed = failed || !result;
    }

    if (!failed) {
      handleClose();
    } else {
      // Something landed even if something else did not, so drop the selection
      // rather than inviting a retry that would duplicate the successful half.
      setSelectedIds(new Set());
    }
  }, [courses, selectedIds, importCourse, importAssignment, handleClose]);

  const columns = useMemo<TreeTableColumn[]>(
    () => [
      {
        header: "Course / assignment",
        render: (node) => {
          if (isCourseNode(node)) {
            const course = node.data as ShareableTreeCourse;

            return (
              <Group gap="xs" wrap="nowrap">
                <Text size="sm" fw={500}>
                  {course.course_name}
                </Text>
                {/* A badge can't take focus, so what its tooltip says is also
                    given as text for screen readers. */}
                {course.is_official ? (
                  <>
                    <Tooltip label={`Comes with ${course.book_title}`} position="top">
                      <Badge size="sm" variant="filled">
                        Official
                      </Badge>
                    </Tooltip>
                    <VisuallyHidden>{`, comes with ${course.book_title}`}</VisuallyHidden>
                  </>
                ) : null}
                {course.is_mine ? (
                  <Badge size="md" variant="light" color="gray">
                    Yours
                  </Badge>
                ) : null}
              </Group>
            );
          }

          const assignment = node.data as ShareableTreeAssignment;
          const importedAs = assignment.imported_as ? ` as “${assignment.imported_as}”` : "";

          return (
            <Group gap="xs" wrap="nowrap">
              <Text size="sm" c={assignment.already_imported ? "dimmed" : undefined}>
                {assignment.name}
              </Text>
              {assignment.already_imported ? (
                <>
                  <Tooltip label={`Already in this course${importedAs}`} position="top">
                    <Badge size="sm" variant="light" color="green">
                      Imported
                    </Badge>
                  </Tooltip>
                  <VisuallyHidden>{`, already in this course${importedAs}`}</VisuallyHidden>
                </>
              ) : null}
            </Group>
          );
        }
      },
      {
        header: "Book",
        width: "18rem",
        render: (node) =>
          isCourseNode(node) ? (
            <Stack gap={0}>
              <Text size="xs" c="var(--rs-text)">
                {(node.data as ShareableTreeCourse).book_title}
              </Text>
              {(node.data as ShareableTreeCourse).institution ? (
                <Text size="xs" c="var(--rs-text)">
                  {(node.data as ShareableTreeCourse).institution}
                </Text>
              ) : null}
            </Stack>
          ) : null
      },
      {
        header: "Contents",
        width: "7rem",
        render: (node) => (
          <Text size="xs" c="var(--rs-text)">
            {isCourseNode(node)
              ? `${(node.data as ShareableTreeCourse).shareable_count} assignment${
                  (node.data as ShareableTreeCourse).shareable_count === 1 ? "" : "s"
                }`
              : `${(node.data as ShareableTreeAssignment).question_count} question${
                  (node.data as ShareableTreeAssignment).question_count === 1 ? "" : "s"
                }`}
          </Text>
        )
      },
      {
        header: <span className={styles.visuallyHidden}>Assignment actions</span>,
        width: "6rem",
        // A real button so the question list stays reachable from the keyboard;
        // the row itself has no click handler in this tree.
        render: (node) =>
          isCourseNode(node) ? null : (
            <button
              type="button"
              className={styles.nameButton}
              aria-label={`Preview ${(node.data as ShareableTreeAssignment).name}`}
              onClick={() => setPreviewId((node.data as ShareableTreeAssignment).id)}
            >
              Preview
            </button>
          )
      }
    ],
    []
  );

  const selectedCount = selectedIds.size;
  const isImporting = isImportingOne || isImportingCourse;
  const totalPages = data?.pagination.pages ?? 0;
  const totalCourses = data?.pagination.total ?? courses.length;
  const isFirstPage = page === 0;
  const isLastPage = page >= totalPages - 1;

  let resultsMessage = "";

  if (resultsChanged && data && !isFetching) {
    resultsMessage = courses.length
      ? `${totalCourses} course${totalCourses === 1 ? "" : "s"} found${
          totalPages > 1 ? `, page ${page + 1} of ${totalPages}` : ""
        }.`
      : "No courses match your search.";
  }
  const announcedResults = useSearchAnnouncement(
    resultsMessage,
    JSON.stringify([search, useBaseCourse, onlyMyCourses, page])
  );

  return (
    <Modal
      opened={visible}
      onClose={handleClose}
      // Escape in the preview closes only the preview, not this dialog too.
      closeOnEscape={previewId === null}
      title="Import assignments"
      closeButtonProps={{ "aria-label": "Close import assignments dialog" }}
      size="72rem"
    >
      <Stack gap="md">
        <VisuallyHidden role="status" aria-atomic="true">
          {announcedResults}
        </VisuallyHidden>
        <Group justify="space-between" align="center">
          <SearchInput
            value={search}
            onChange={handleSearchChange}
            placeholder="Search courses, institutions and books"
            ariaLabel="Search courses"
            className={styles.search}
          />
          <Group gap="lg" wrap="nowrap">
            <Switch
              label="Only for this book"
              checked={useBaseCourse}
              onChange={(e) => {
                setUseBaseCourse(e.currentTarget.checked);
                setPage(0);
                setResultsChanged(true);
              }}
            />
            <Switch
              label="Only courses I teach"
              checked={onlyMyCourses}
              onChange={(e) => {
                setOnlyMyCourses(e.currentTarget.checked);
                setPage(0);
                setResultsChanged(true);
              }}
            />
          </Group>
        </Group>

        {isFetching && !courses.length ? (
          <Text size="sm" c="dimmed">
            Loading courses…
          </Text>
        ) : courses.length ? (
          <TreeTable
            value={tree}
            columns={columns}
            selectionKeys={selectionKeys}
            onSelect={handleSelect}
            onUnselect={handleUnselect}
            ariaLabel="Courses sharing assignments"
          />
        ) : (
          <Text size="sm" c="dimmed">
            No courses match your search.
          </Text>
        )}

        {totalPages > 1 ? (
          <Group justify="center" gap="sm">
            {/* Inactive rather than disabled at either end, so the button
                keeps focus after the move that reaches it. */}
            <Button
              variant="default"
              size="xs"
              aria-label="Previous page"
              {...inactiveButtonProps(isFirstPage)}
              onClick={() => {
                if (!isFirstPage) {
                  changePage(page - 1);
                }
              }}
            >
              Previous
            </Button>
            <Text size="xs" c="dimmed">
              Page {page + 1} of {totalPages}
            </Text>
            <Button
              variant="default"
              size="xs"
              aria-label="Next page"
              {...inactiveButtonProps(isLastPage)}
              onClick={() => {
                if (!isLastPage) {
                  changePage(page + 1);
                }
              }}
            >
              Next
            </Button>
          </Group>
        ) : null}

        <Text size="xs" c="var(--rs-text)">
          Checking a course takes everything it offers. Imports start hidden, exercises are used
          where they live rather than copied into your book, and anything you already have is
          skipped.
        </Text>

        <Group justify="flex-end">
          <Button variant="default" onClick={handleClose}>
            Cancel
          </Button>
          <Button onClick={handleImport} loading={isImporting} disabled={selectedCount === 0}>
            {selectedCount === 0
              ? "Import"
              : `Import ${selectedCount} assignment${selectedCount === 1 ? "" : "s"}`}
          </Button>
        </Group>
      </Stack>

      <ImportPreviewPanel assignmentId={previewId} onClose={() => setPreviewId(null)} />
    </Modal>
  );
};

import sortBy from "lodash/sortBy";

import { Exercise, supportedExerciseTypesToEdit } from "@/types/exercises";
import { SelectedKey, TreeNode } from "@/types/treeNode";

export const createExerciseId = (): string => {
  const today = new Date();
  const date =
    today.getFullYear() +
    (today.getMonth() + 1).toString().padStart(2, "0") +
    today.getDate().toString().padStart(2, "0");
  const randInt = Math.floor(Math.random() * 10000);

  return `exercise_${date}_${randInt}`;
};

export const isGeneratedExerciseId = (name: string): boolean =>
  /^exercise_\d{8}_\d{1,4}$/.test(name);

export const getLeafNodes = (tree: TreeNode[]): TreeNode[] => {
  const leaves: TreeNode[] = [];

  const traverse = (node: TreeNode) => {
    if (!node.children) {
      leaves.push(node);
      return;
    }

    for (const child of node.children) {
      traverse(child);
    }
  };

  for (const node of tree) {
    traverse(node);
  }

  return leaves;
};

export const getSelectedKeys = (
  tree: TreeNode[],
  exercises: Exercise[],
  checkedByDefault: boolean = false
): Record<string, SelectedKey> => {
  const result: Record<string, SelectedKey> = {};
  const exercisesNames = exercises.map((ex) => ex.name);

  // An exercise is a node without children. A section with no exercises under
  // it, such as a section of readings once its pages are filtered out, has
  // nothing to check: it returns null and counts toward neither state of its
  // chapter, which it would otherwise keep from ever being fully checked.
  const traverse = (node: TreeNode): SelectedKey | null => {
    const key = node.key as string;
    const isLeaf = !node.children;
    const isChecked = checkedByDefault || exercisesNames.includes(key);

    if (isLeaf) {
      result[key] = { checked: isChecked, partialChecked: false };
      return result[key];
    }

    let anyChildChecked = false;
    let allChildrenChecked = true;
    let hasExercises = false;

    for (const child of node.children || []) {
      const childStatus = traverse(child);

      if (childStatus) {
        hasExercises = true;
        if (childStatus.checked || childStatus.partialChecked) {
          anyChildChecked = true;
        }
        if (!childStatus.checked) {
          allChildrenChecked = false;
        }
      }
    }

    const nodeChecked = hasExercises && allChildrenChecked;
    const nodePartialChecked = anyChildChecked && !allChildrenChecked;

    result[key] = {
      checked: nodeChecked,
      partialChecked: nodePartialChecked
    };

    return hasExercises ? result[key] : null;
  };

  for (const node of tree) {
    traverse(node);
  }

  return result;
};

export const filterAvailableExercises = (
  nodes: TreeNode[],
  currentLevel: number = 0
): TreeNode[] => {
  return nodes
    .filter((node) => node.data.question_type !== "page")
    .map((node) => ({
      ...node,
      level: currentLevel,
      disabled: node.children
        ? !node.children.filter((n) => n.data.question_type !== "page").length
        : false,
      children: node.children
        ? filterAvailableExercises(node.children, currentLevel + 1)
        : undefined
    }));
};

export const removeChildrenWithoutTitleImmutable = (nodes: TreeNode[]): TreeNode[] => {
  return nodes
    .map((node) => {
      const { children, ...rest } = node;

      const filteredChildren = children
        ? removeChildrenWithoutTitleImmutable(children).filter((child) => child.data?.title)
        : [];

      return filteredChildren.length > 0 ? { ...rest, children: filteredChildren } : { ...rest };
    })
    .filter((node) => node.data?.title);
};

export const getExercisesWithoutReadings = (exercises: Exercise[]) => {
  return sortBy(
    exercises.filter((ex) => !ex.reading_assignment && ex.question_type !== "page"),
    (exercise) => exercise.sorting_priority
  );
};

/**
 * An exercise can be opened in the editor only if the current user wrote it, its
 * type has an editor, and it carries the JSON the editor reads. Shared by the
 * table's edit affordance and by the deep-link handler, so a link can never open
 * something the pencil icon would have hidden.
 */
export const isExerciseEditable = (exercise: Exercise, username?: string | null): boolean =>
  exercise.owner === username &&
  supportedExerciseTypesToEdit.includes(exercise.question_type) &&
  !!exercise.question_json;

const shouldIncludeNode = (node: TreeNode, selectedTypes: string[]): boolean =>
  !node.children?.length
    ? selectedTypes.includes(node.data?.question_type)
    : node.children.length > 0;

export const filterExercisesByQuestionType = (
  nodes: TreeNode[],
  selectedQuestionTypes: string[] = []
): TreeNode[] => {
  if (selectedQuestionTypes.length === 0) return nodes;

  return nodes
    .map((node) => ({
      ...node,
      children: node.children
        ? filterExercisesByQuestionType(node.children, selectedQuestionTypes)
        : undefined
    }))
    .filter((node) => shouldIncludeNode(node, selectedQuestionTypes));
};

export const filterOutExercisesByQuestionType = (
  nodes: TreeNode[],
  questionTypes: string[]
): TreeNode[] => {
  return nodes
    .map((node) => ({
      ...node,
      children: node.children
        ? filterOutExercisesByQuestionType(node.children, questionTypes)
        : undefined
    }))
    .filter((node) => !questionTypes.includes(node.data?.question_type));
};

const shouldIncludeFromSourceNode = (node: TreeNode, fromSourceOnly: boolean): boolean =>
  !node.children?.length
    ? fromSourceOnly
      ? node.data?.from_source === true
      : true
    : node.children.length > 0;

export const filterExercisesByFromSource = (
  nodes: TreeNode[],
  fromSourceOnly: boolean = false
): TreeNode[] => {
  if (!fromSourceOnly) return nodes;

  return nodes
    .map((node) => ({
      ...node,
      children: node.children
        ? filterExercisesByFromSource(node.children, fromSourceOnly)
        : undefined
    }))
    .filter((node) => shouldIncludeFromSourceNode(node, fromSourceOnly));
};

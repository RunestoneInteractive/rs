import { UniqueIdentifier } from "@dnd-kit/core";
import { Menu } from "@mantine/core";
import classNames from "classnames";
import { ReactNode } from "react";

import { Icon } from "../Icon";

import styles from "./ReorderMenu.module.css";

interface ReorderMenuProps {
  /** The handle's name, such as "Reorder option 2". */
  label: string;
  /** Finds the handle again after a move; see useReorderMenuMove. */
  itemId: UniqueIdentifier;
  index: number;
  count: number;
  onMove: (toIndex: number) => void;
  /** dnd-kit's attributes and listeners, so the handle still drags. */
  handleProps: object;
  className?: string;
  children: ReactNode;
}

/**
 * A drag handle that also opens Move up, Move down, Move to top and Move to
 * bottom, since dragging needs a steady pointer (2.5.7). Opening puts focus on
 * the first move that applies, rather than on a placeholder, so a screen reader
 * names a move at once. Mantine would otherwise take a disabled item, so it is
 * marked here.
 */
export const ReorderMenu = ({
  label,
  itemId,
  index,
  count,
  onMove,
  handleProps,
  className,
  children
}: ReorderMenuProps) => {
  const isFirst = index === 0;
  const isLast = index === count - 1;

  return (
    <Menu position="bottom-end" returnFocus withInitialFocusPlaceholder={false}>
      <Menu.Target>
        <button
          type="button"
          className={classNames(styles.handle, className)}
          {...handleProps}
          // The handle opens a menu, so it says so rather than calling itself sortable.
          aria-roledescription={undefined}
          aria-label={label}
          data-reorder-handle={String(itemId)}
        >
          {children}
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<Icon name="arrow-up" size={16} />}
          disabled={isFirst}
          data-autofocus={!isFirst || undefined}
          onClick={() => onMove(index - 1)}
        >
          Move up
        </Menu.Item>
        <Menu.Item
          leftSection={<Icon name="arrow-down" size={16} />}
          disabled={isLast}
          data-autofocus={(isFirst && !isLast) || undefined}
          onClick={() => onMove(index + 1)}
        >
          Move down
        </Menu.Item>
        <Menu.Item
          leftSection={<Icon name="arrow-bar-to-up" size={16} />}
          disabled={isFirst}
          onClick={() => onMove(0)}
        >
          Move to top
        </Menu.Item>
        <Menu.Item
          leftSection={<Icon name="arrow-bar-to-down" size={16} />}
          disabled={isLast}
          onClick={() => onMove(count - 1)}
        >
          Move to bottom
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
};

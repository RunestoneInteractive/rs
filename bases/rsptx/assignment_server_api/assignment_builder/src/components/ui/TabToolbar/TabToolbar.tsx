import { ReactNode, Ref } from "react";

import { Toolbar } from "../Toolbar/Toolbar";

import styles from "./TabToolbar.module.css";

interface TabToolbarProps {
  title: string;
  count: number;
  headingLevel?: 2 | 3;
  scrolled?: boolean;
  leading?: ReactNode;
  titleExtra?: ReactNode;
  children?: ReactNode;
  /** Makes the heading focusable from script and hands it over. */
  headingRef?: Ref<HTMLHeadingElement>;
}

export const TabToolbar = ({
  title,
  count,
  headingLevel = 3,
  scrolled = false,
  leading,
  titleExtra,
  children,
  headingRef
}: TabToolbarProps) => {
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <Toolbar
      className={styles.toolbar}
      data-scrolled={scrolled || undefined}
      start={
        <div className={styles.titleGroup}>
          {leading}
          <Heading ref={headingRef} className={styles.title} tabIndex={headingRef ? -1 : undefined}>
            {title}
          </Heading>
          <span className={styles.countBadge}>{count}</span>
          {titleExtra}
        </div>
      }
      end={children}
    />
  );
};

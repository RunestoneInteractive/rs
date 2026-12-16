import { ActionIcon, Group, Tooltip } from "@mantine/core";
import { ReactNode, FC, Ref } from "react";

import { Icon } from "@/components/ui/Icon";

import styles from "./styles/ExerciseStepWrapper.module.css";

const INFO_TRIGGER_SIZE = 40;

interface ExerciseStepWrapperProps {
  title: string;
  description: string;
  children: ReactNode;
  /** Makes the step's heading focusable from script and hands it over. */
  headingRef?: Ref<HTMLHeadingElement>;
}

export const ExerciseStepWrapper: FC<ExerciseStepWrapperProps> = ({
  title,
  description,
  children,
  headingRef
}) => {
  return (
    <div className={styles.stepContainer}>
      <div className={styles.stepCard}>
        <div className={styles.stepHeader}>
          <Group align="center" gap={4}>
            <h3 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
              {title}
            </h3>
            <Tooltip
              label={description}
              position="right"
              openDelay={150}
              multiline
              w={300}
              events={{ hover: true, focus: true, touch: true }}
            >
              <ActionIcon
                variant="subtle"
                color="gray"
                size={INFO_TRIGGER_SIZE}
                className={styles.infoIcon}
                aria-label="About this step"
              >
                <Icon name="info-circle" />
              </ActionIcon>
            </Tooltip>
          </Group>
        </div>

        <div className={styles.stepContent}>
          <div className={styles.contentSection}>{children}</div>
        </div>
      </div>
    </div>
  );
};

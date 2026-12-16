import React from "react";

import { Icon } from "@/components/ui/Icon";

import styles from "./ValidationMessage.module.css";

interface ValidationMessageProps {
  errors: string[];
}

export const ValidationMessage: React.FC<ValidationMessageProps> = ({ errors }) => {
  if (errors.length === 0) {
    return null;
  }

  return (
    // Not an alert: it updates with every keystroke. The editor speaks it when
    // a step can't be left.
    <div className={styles.bar}>
      <span className={styles.icon}>
        <Icon name="exclamation-triangle" size={16} />
      </span>
      <ul className={styles.list}>
        {errors.map((error, index) => (
          <li key={index}>{error}</li>
        ))}
      </ul>
    </div>
  );
};

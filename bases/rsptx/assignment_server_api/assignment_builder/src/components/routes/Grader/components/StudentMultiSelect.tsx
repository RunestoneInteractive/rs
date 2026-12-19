import { Center, Checkbox, Loader, TextInput, VisuallyHidden } from "@mantine/core";
import { RosterStudent, useGetCourseRosterQuery } from "@store/grader/grader.logic.api";
import React, { useId, useMemo, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { useSearchAnnouncement } from "@/hooks/useSearchAnnouncement";

import styles from "../Grader.module.css";

interface StudentMultiSelectProps {
  selected: string[];
  onChange: (sids: string[]) => void;
  label?: string;
  height?: number;
  /** A message about the selection, shown under the list and announced. */
  error?: string | null;
}

const displayName = (s: RosterStudent) => {
  const name = `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim();

  return name ? `${name} (${s.username})` : s.username;
};

export const StudentMultiSelect: React.FC<StudentMultiSelectProps> = ({
  selected,
  onChange,
  label = "Students",
  height = 220,
  error = null
}) => {
  const { data: roster, isLoading, isError } = useGetCourseRosterQuery();
  const [search, setSearch] = useState("");
  const searchInputId = useId();
  const labelId = useId();
  const errorId = useId();

  const students = useMemo(() => {
    const list = roster ?? [];

    return [...list].sort((a, b) => displayName(a).localeCompare(displayName(b)));
  }, [roster]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return students;
    return students.filter((s) => displayName(s).toLowerCase().includes(term));
  }, [students, search]);
  const searchStatus = useSearchAnnouncement(
    search.trim() && !isLoading && !isError
      ? `${filtered.length} of ${students.length} students shown.`
      : "",
    search
  );

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((s) => selectedSet.has(s.username));

  const toggle = (username: string) => {
    if (selectedSet.has(username)) {
      onChange(selected.filter((u) => u !== username));
    } else {
      onChange([...selected, username]);
    }
  };

  const toggleAllFiltered = () => {
    if (allFilteredSelected) {
      const remove = new Set(filtered.map((s) => s.username));

      onChange(selected.filter((u) => !remove.has(u)));
    } else {
      const merged = new Set(selected);

      filtered.forEach((s) => merged.add(s.username));
      onChange(Array.from(merged));
    }
  };

  return (
    <div className={styles.multiSelectRoot}>
      <div className={`${styles.sectionCardHead} ${styles.multiSelectHead}`}>
        <label id={labelId} className={styles.fieldHint} htmlFor={searchInputId}>
          {label}
          {selected.length > 0 && (
            <span className={styles.textSubtle}> &middot; {selected.length} selected</span>
          )}
        </label>
        <button type="button" onClick={toggleAllFiltered} className={styles.linkButton}>
          {allFilteredSelected ? "Clear all" : "Select all"}
        </button>
      </div>
      <TextInput
        id={searchInputId}
        value={search}
        onChange={(e) => setSearch(e.currentTarget.value)}
        placeholder="Search students…"
        leftSection={<Icon name="search" />}
        size="sm"
      />
      {/* Announces how many students a search leaves. Empty without a search,
          so opening the list announces nothing. */}
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
        {searchStatus}
      </VisuallyHidden>
      {/* The label names the checkboxes as a group, as well as the search box. */}
      <div
        className={styles.rosterList}
        style={{ maxHeight: height }}
        role="group"
        aria-labelledby={labelId}
        aria-describedby={error ? errorId : undefined}
      >
        {isLoading ? (
          <Center p="md">
            <Loader size="sm" />
          </Center>
        ) : isError ? (
          <p className={styles.errorText}>Couldn't load the roster. Try again.</p>
        ) : filtered.length === 0 ? (
          <p className={`${styles.textSubtle} ${styles.rosterEmpty}`}>
            No students match the search.
          </p>
        ) : (
          filtered.map((s) => (
            <div key={s.username} className={styles.rosterRow}>
              <Checkbox
                id={`sms-${s.username}`}
                checked={selectedSet.has(s.username)}
                onChange={() => toggle(s.username)}
                label={displayName(s)}
                size="sm"
              />
            </div>
          ))
        )}
      </div>
      {error && (
        <p id={errorId} role="alert" className={styles.multiSelectError}>
          {error}
        </p>
      )}
    </div>
  );
};

export default StudentMultiSelect;

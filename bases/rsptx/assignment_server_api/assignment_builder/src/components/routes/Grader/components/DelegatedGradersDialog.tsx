import { Button, Group, Loader, Modal, Stack, Text } from "@mantine/core";
import {
  DelegatedGraderUser,
  useGetDelegatedGradersQuery,
  useGrantDelegatedGraderMutation,
  useRevokeDelegatedGraderMutation
} from "@store/grader/grader.logic.api";
import React, { useState } from "react";

import { Select } from "@/components/ui/Pickers";

interface Props {
  opened: boolean;
  onClose: () => void;
}

const userLabel = (user: DelegatedGraderUser): string => {
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");

  return name ? `${name} (${user.username})` : user.username;
};

export const DelegatedGradersDialog: React.FC<Props> = ({ opened, onClose }) => {
  const { data, isLoading, isError } = useGetDelegatedGradersQuery(undefined, { skip: !opened });
  const [grant, { isLoading: isGranting }] = useGrantDelegatedGraderMutation();
  const [revoke, { isLoading: isRevoking }] = useRevokeDelegatedGraderMutation();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState(false);

  const add = async () => {
    if (!selectedId) return;
    setMutationError(false);
    try {
      await grant(Number(selectedId)).unwrap();
      setSelectedId(null);
    } catch {
      setMutationError(true);
    }
  };

  const remove = async (userId: number) => {
    setMutationError(false);
    try {
      await revoke(userId).unwrap();
    } catch {
      setMutationError(true);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Manage delegated graders"
      closeButtonProps={{ "aria-label": "Close delegated graders dialog" }}
      centered
    >
      <Stack gap="md">
        <Text size="sm" c="var(--rs-text)">
          Delegated graders can open only assignments with anonymous grading enabled. Student
          identities remain hidden from them.
        </Text>

        {isLoading && <Loader size="sm" />}
        {isError && <Text c="red">Could not load course graders.</Text>}
        {mutationError && <Text c="red">Could not update delegated grader access.</Text>}

        {data && (
          <>
            <Group align="end" wrap="nowrap">
              <Select
                label="Course member"
                placeholder="Select a student"
                searchable
                clearable
                value={selectedId}
                onChange={setSelectedId}
                data={data.eligible_students.map((candidate) => ({
                  value: String(candidate.id),
                  label: userLabel(candidate)
                }))}
                style={{ flex: 1 }}
              />
              <Button onClick={add} disabled={!selectedId} loading={isGranting}>
                Add
              </Button>
            </Group>

            <Stack gap="xs">
              <Text fw={600} size="sm">
                Current graders
              </Text>
              {data.graders.length === 0 ? (
                <Text size="sm" c="dimmed">
                  No delegated graders yet.
                </Text>
              ) : (
                data.graders.map((grader) => (
                  <Group key={grader.id} justify="space-between" wrap="nowrap">
                    <Text size="sm">{userLabel(grader)}</Text>
                    <Button
                      size="xs"
                      variant="subtle"
                      color="red"
                      styles={{ root: { color: "var(--rs-danger-text)" } }}
                      disabled={isRevoking}
                      onClick={() => remove(grader.id)}
                    >
                      Remove
                    </Button>
                  </Group>
                ))
              )}
            </Stack>
          </>
        )}
      </Stack>
    </Modal>
  );
};

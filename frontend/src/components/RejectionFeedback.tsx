import { Button, Card, Group, Modal, Spoiler, Stack, Text, Textarea, Title } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ApplicationDetail, ApplicationRow } from "../api/client";
import { useMoveApplication, useSaveRejectionFeedback } from "../api/hooks";

/** The stage that takes feedback, by id, as `domain/workflow.py` has it: renamed, it still does. */
export const REJECTED = "rejected";

/** The API's limit (`REJECTION_FEEDBACK_MAX`), counted as it counts: an emoji is one character. */
export const FEEDBACK_MAX = 10_000;
const tooLong = (text: string) => [...text].length > FEEDBACK_MAX;

/**
 * The dialog both ways in share: somewhere to write or paste what they said. Nothing saves until
 * you confirm, and if the save fails, what you typed is still here.
 */
function FeedbackModal({
  app,
  title,
  label,
  confirm,
  loading,
  onSave,
  onClose,
}: {
  app: Pick<ApplicationRow, "company_name" | "role_title" | "rejection_feedback">;
  title: string;
  label: string;
  confirm: string;
  loading: boolean;
  onSave: (text: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(["applications", "common"]);
  const [saved] = useState(app.rejection_feedback ?? "");
  const [text, setText] = useState(saved);
  const over = tooLong(text);
  return (
    <Modal
      opened
      onClose={onClose}
      title={title}
      size="lg"
      closeOnEscape={!loading}
      closeOnClickOutside={!loading && text === saved} // a stray click mustn't lose a pasted email
      withCloseButton={!loading}
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {t("rejection.where", { company: app.company_name, role: app.role_title })}
        </Text>
        <Textarea
          label={label}
          placeholder={t("rejection.placeholder")}
          autosize
          minRows={4}
          maxRows={16}
          data-autofocus
          value={text}
          // Said, not cut short: a long email pasted in would lose its end without a word.
          error={over ? t("rejection.tooLong", { max: FEEDBACK_MAX }) : undefined}
          onChange={(e) => setText(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            {t("common:actions.cancel")}
          </Button>
          <Button onClick={() => onSave(text)} disabled={over} loading={loading}>
            {confirm}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * Moving an application to Rejected, asking first for any feedback they gave. It's optional, and
 * the application only moves when you confirm. Rejected before, it starts with what's saved.
 */
export function RejectModal({
  app,
  stage,
  onMoved,
  onClose,
}: {
  app: ApplicationRow;
  /** Rejected: its name as the API sent it, and as it's shown. */
  stage: { name?: string; shown: string };
  onMoved?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("applications");
  const move = useMoveApplication();
  return (
    <FeedbackModal
      app={app}
      title={t("rejection.moveTitle", { stage: stage.shown })}
      label={t("rejection.optionalLabel")}
      confirm={t("rejection.moveTitle", { stage: stage.shown })}
      loading={move.isPending}
      onClose={onClose}
      onSave={(text) =>
        move.mutate(
          {
            id: app.id,
            to_stage: REJECTED,
            stageName: stage.name,
            // Sent empty only to clear what's there. An older server knows no feedback, and would refuse it.
            rejectionFeedback: text.trim() || app.rejection_feedback != null ? text : undefined,
          },
          {
            onSuccess: () => {
              onClose();
              onMoved?.();
            },
          },
        )
      }
    />
  );
}

/** What they said, on a rejected application (or one reopened since), to add, read or edit. */
export function RejectionFeedbackCard({ app }: { app: ApplicationDetail }) {
  const { t } = useTranslation("applications");
  const save = useSaveRejectionFeedback();
  const [editing, setEditing] = useState(false);
  const feedback = app.rejection_feedback;
  if (app.stage !== REJECTED && !feedback) return null;
  const action = feedback ? t("rejection.edit") : t("rejection.add");
  return (
    <Card withBorder>
      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={4}>{t("rejection.title")}</Title>
          <Button size="compact-sm" variant="light" onClick={() => setEditing(true)}>
            {action}
          </Button>
        </Group>
        {feedback ? (
          // A pasted email can be long: folded, the rest of the page stays in reach.
          <Spoiler maxHeight={200} showLabel={t("rejection.showAll")} hideLabel={t("rejection.showLess")}>
            <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {feedback}
            </Text>
          </Spoiler>
        ) : (
          <Text size="sm" c="dimmed">
            {t("rejection.none")}
          </Text>
        )}
      </Stack>
      {editing && (
        <FeedbackModal
          app={app}
          title={action}
          label={t("rejection.label")}
          confirm={t("rejection.save")}
          loading={save.isPending}
          onClose={() => setEditing(false)}
          onSave={(text) =>
            save.mutate(
              { id: app.id, feedback: text.trim() ? text : null },
              { onSuccess: () => setEditing(false) },
            )
          }
        />
      )}
    </Card>
  );
}

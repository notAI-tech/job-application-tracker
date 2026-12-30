import { Button, Card, Group, Modal, Spoiler, Stack, Text, Textarea, Title } from "@mantine/core";
import { IconPencil, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ApplicationDetail, ApplicationRow } from "../api/client";
import { useMoveApplication, useSaveRejectionFeedback, type WorkflowStage } from "../api/hooks";
import { REJECTED, REJECTION_FEEDBACK_MAX, feedbackToSend } from "../utils/rejection";
import { stageName } from "../utils/stageName";
import { useKeepsEscape } from "./quickViewEscape";

/** What they said, in one box. Nothing is saved until you confirm. */
function FeedbackModal({
  title,
  app,
  hint,
  confirm,
  loading,
  onSave,
  onClose,
}: {
  title: string;
  app: ApplicationRow;
  hint?: string;
  confirm: string;
  loading: boolean;
  /** With what `feedbackToSend` makes of the text: undefined when there's nothing to change. */
  onSave: (feedback: string | undefined) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(["applications", "common"]);
  useKeepsEscape();
  // As it was when the dialog opened, whatever a refresh brings.
  const [before] = useState(app.rejection_feedback);
  const initial = before ?? "";
  const [text, setText] = useState(initial);
  // Counted as the server does (characters, not UTF-16 units), and never cut short: a pasted
  // email that's too long says so instead of losing its end.
  const length = [...text].length;
  const tooLong = length > REJECTION_FEEDBACK_MAX;
  return (
    <Modal
      opened
      onClose={onClose}
      title={title}
      size="lg"
      // Once you've typed something, only the buttons close it. While saving, nothing does: if the
      // save fails, what you typed is still here.
      closeOnEscape={!loading && text === initial}
      closeOnClickOutside={!loading && text === initial}
      withCloseButton={!loading}
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {t("rejection.where", { company: app.company_name, role: app.role_title })}
        </Text>
        <Textarea
          label={t("rejection.label")}
          description={hint}
          placeholder={t("rejection.placeholder")}
          autosize
          minRows={4}
          maxRows={16}
          data-autofocus
          readOnly={loading} // the save has what you'd typed by then
          value={text}
          error={tooLong ? t("rejection.tooLong", { count: length, max: REJECTION_FEEDBACK_MAX }) : undefined}
          onChange={(e) => setText(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            {t("common:actions.cancel")}
          </Button>
          <Button onClick={() => onSave(feedbackToSend(text, before))} disabled={tooLong} loading={loading}>
            {confirm}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/**
 * Moving an application to Rejected, with room for the feedback they gave (optional). It only
 * moves when you confirm; one that was rejected before starts from the feedback it has.
 */
export function RejectModal({
  app,
  stage,
  onMoved,
  onClose,
}: {
  app: ApplicationRow;
  stage: Pick<WorkflowStage, "id" | "name">;
  onMoved?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("applications");
  const move = useMoveApplication();
  const [before] = useState(app.rejection_feedback); // the hint goes with the text it opened with
  const title = t("rejection.moveTo", { stage: stageName(stage) });
  return (
    <FeedbackModal
      title={title}
      app={app}
      hint={before ? t("rejection.fromBefore") : t("rejection.optional")}
      confirm={title}
      loading={move.isPending}
      onClose={onClose}
      onSave={(rejectionFeedback) =>
        move.mutate(
          {
            id: app.id,
            to_stage: stage.id,
            stageName: stage.name,
            rejectionFeedback,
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

/**
 * The feedback on an application, with Edit, or Add while it's rejected and has none. Feedback
 * outlives an undo or a reopening, so it shows whatever the stage is now.
 */
export function RejectionFeedbackCard({ app }: { app: ApplicationDetail }) {
  const { t } = useTranslation(["applications", "common"]);
  const [editing, setEditing] = useState(false);
  const save = useSaveRejectionFeedback();
  const feedback = app.rejection_feedback ?? null; // an older server sends none
  // Kept while you're typing, even if a refresh finds it moved on (in another tab, say).
  if (feedback === null && app.stage !== REJECTED && !editing) return null;
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={4}>{t("rejection.title")}</Title>
          <Button
            size="compact-sm"
            variant="subtle"
            leftSection={feedback === null ? <IconPlus size={14} /> : <IconPencil size={14} />}
            onClick={() => setEditing(true)}
          >
            {feedback === null ? t("rejection.add") : t("rejection.edit")}
          </Button>
        </Group>
        {feedback === null ? (
          <Text size="sm" c="dimmed">
            {t("rejection.none")}
          </Text>
        ) : (
          // A pasted email folds after 13 lines, so the rest of the page stays in reach.
          <Spoiler maxHeight={264} showLabel={t("rejection.showAll")} hideLabel={t("rejection.showLess")}>
            <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {feedback}
            </Text>
          </Spoiler>
        )}
        {feedback !== null && app.stage !== REJECTED && (
          <Text size="xs" c="dimmed">
            {t("rejection.notNow")}
          </Text>
        )}
      </Stack>
      {editing && (
        <FeedbackModal
          title={t("rejection.title")}
          app={app}
          hint={feedback === null ? undefined : t("rejection.clearHint")}
          confirm={t("common:actions.save")}
          loading={save.isPending}
          onClose={() => setEditing(false)}
          onSave={(text) =>
            text === undefined
              ? setEditing(false)
              : save.mutate({ id: app.id, feedback: text }, { onSuccess: () => setEditing(false) })
          }
        />
      )}
    </Card>
  );
}

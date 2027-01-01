import { Button, Card, Group, Modal, Spoiler, Stack, Text, Textarea, Title } from "@mantine/core";
import { IconPencil, IconPlus } from "@tabler/icons-react";
import { createContext, useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ApplicationDetail, ApplicationRow } from "../api/client";
import { useMoveApplication, useSaveRejectionFeedback } from "../api/hooks";
import { FEEDBACK_MAX, feedbackLength, wasRejected } from "../utils/rejection";
import { stageName } from "../utils/stageName";

/**
 * Told when a feedback dialog opens and closes. The quick view listens, so Escape closes the dialog
 * alone: each Mantine overlay hears Escape for itself, and the drawer would go too, with what you typed.
 */
export const FeedbackDialogOpen = createContext<(open: boolean) => void>(() => {});

/** The feedback box in a dialog, for the move to Rejected and for adding or editing it later. */
function FeedbackModal({
  title,
  where,
  hint,
  initial,
  confirm,
  needsChange = false,
  saving,
  onConfirm,
  onClose,
}: {
  title: string;
  where: string;
  hint?: string;
  initial: string;
  confirm: string;
  needsChange?: boolean; // nothing to confirm until the text changes
  saving: boolean;
  onConfirm: (text: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(["applications", "common"]);
  const [text, setText] = useState(initial);
  const dialogOpen = useContext(FeedbackDialogOpen);
  useEffect(() => {
    dialogOpen(true);
    return () => dialogOpen(false);
  }, [dialogOpen]);
  const changed = text !== initial;
  const length = feedbackLength(text);
  const tooLong = length > FEEDBACK_MAX;
  // Escape, the cross or a click outside: easy to do by accident, so not without asking once you've
  // typed something, and not at all while saving (if that fails, what you typed is still here).
  const dismiss = () => {
    if (saving || (changed && !window.confirm(t("feedback.discardConfirm")))) return;
    onClose();
  };
  return (
    <Modal opened onClose={dismiss} title={title} size="lg">
      <Stack>
        <Text size="sm" c="dimmed">
          {where}
        </Text>
        <Textarea
          label={t("feedback.label")}
          description={hint}
          placeholder={t("feedback.placeholder")}
          autosize
          minRows={4}
          maxRows={16}
          data-autofocus
          value={text}
          // Not maxLength: that would cut a long paste short without saying so.
          error={tooLong ? t("feedback.tooLong", { length, max: FEEDBACK_MAX }) : undefined}
          onChange={(e) => setText(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={saving}>
            {t("common:actions.cancel")}
          </Button>
          <Button
            loading={saving}
            disabled={tooLong || (needsChange && !changed)}
            onClick={() => onConfirm(text)}
          >
            {confirm}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Moving an application to Rejected: asks what they said (optional), and nothing moves until you confirm. */
export function RejectModal({
  app,
  stage,
  onMoved,
  onClose,
}: {
  app: Pick<ApplicationRow, "id" | "company_name" | "role_title" | "rejection_feedback">;
  stage: { id: string; name: string };
  onMoved?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("applications");
  const move = useMoveApplication();
  // From an earlier rejection. An older server sends none.
  const earlier = app.rejection_feedback ?? null;
  return (
    <FeedbackModal
      title={t("feedback.moveTitle", { stage: stageName(stage) })}
      where={t("feedback.where", { company: app.company_name, role: app.role_title })}
      hint={earlier === null ? t("feedback.moveHint") : t("feedback.moveAgainHint")}
      initial={earlier ?? ""}
      confirm={t("feedback.moveConfirm", { stage: stageName(stage) })}
      saving={move.isPending}
      onClose={onClose}
      onConfirm={(text) =>
        move.mutate(
          {
            id: app.id,
            to_stage: stage.id,
            stageName: stage.name,
            // Left out when there's nothing to say or clear; blank clears the earlier feedback.
            rejectionFeedback: text.trim() || earlier !== null ? text : undefined,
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
 * What they said when they turned you down, with Add or Edit: once it's been rejected (even if it's
 * open again), or while there's feedback to show (even if the rejection was undone).
 */
export function RejectionFeedbackCard({ app }: { app: ApplicationDetail }) {
  const { t } = useTranslation(["applications", "common"]);
  const save = useSaveRejectionFeedback();
  const [editing, setEditing] = useState(false);
  const feedback = app.rejection_feedback ?? null;
  // Still there while you're editing, whatever a refresh brings: closing it would lose what you typed.
  if (feedback === null && !editing && !wasRejected(app)) return null;
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={4}>{t("feedback.title")}</Title>
          <Button
            size="compact-xs"
            variant="light"
            leftSection={feedback === null ? <IconPlus size={14} /> : <IconPencil size={14} />}
            onClick={() => setEditing(true)}
          >
            {feedback === null ? t("feedback.add") : t("feedback.edit")}
          </Button>
        </Group>
        {feedback === null ? (
          <Text size="sm" c="dimmed">
            {t("feedback.none")}
          </Text>
        ) : (
          <Spoiler maxHeight={240} showLabel={t("feedback.showAll")} hideLabel={t("feedback.showLess")}>
            <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {feedback}
            </Text>
          </Spoiler>
        )}
      </Stack>
      {editing && (
        <FeedbackModal
          title={feedback === null ? t("feedback.add") : t("feedback.edit")}
          where={t("feedback.where", { company: app.company_name, role: app.role_title })}
          hint={feedback === null ? undefined : t("feedback.editHint")}
          initial={feedback ?? ""}
          confirm={t("common:actions.save")}
          needsChange
          saving={save.isPending}
          onClose={() => setEditing(false)}
          onConfirm={(text) =>
            save.mutate({ id: app.id, feedback: text }, { onSuccess: () => setEditing(false) })
          }
        />
      )}
    </Card>
  );
}

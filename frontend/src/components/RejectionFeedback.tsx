import { Button, Group, Modal, Paper, Spoiler, Stack, Text, Textarea } from "@mantine/core";
import { createContext, useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { ApplicationDetail } from "../api/client";
import { useMoveApplication, useSaveRejectionFeedback } from "../api/hooks";
import { formatNumber } from "../utils/format";
import { stageName } from "../utils/stageName";

/** The stage that takes feedback, by its id, whatever it's called (REJECTED in domain/workflow.py). */
export const REJECTED = "rejected";
/** The API's limit (REJECTION_FEEDBACK_MAX in api/schemas.py), in characters as it counts them. */
const MAX_LENGTH = 10_000;

/**
 * Told when a feedback dialog opens and closes. The quick view is a dialog too, and Esc reaches
 * both: it stops listening while one is open, or it would close and take what you typed with it.
 */
export const FeedbackDialogOpen = createContext<(open: boolean) => void>(() => {});

type FeedbackApplication = Pick<
  ApplicationDetail,
  "id" | "company_name" | "role_title" | "rejection_feedback"
>;

/** Asks what they said. Nothing is saved until you confirm, and it can stay empty. */
function FeedbackModal({
  app,
  title,
  hint,
  confirm,
  needsChange = false,
  loading,
  onSave,
  onClose,
}: {
  app: FeedbackApplication;
  title: string;
  hint: string;
  confirm: string;
  needsChange?: boolean; // confirming does nothing but save the text, so it waits for a change
  loading: boolean;
  onSave: (feedback: string) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation(["applications", "common"]);
  const saved = app.rejection_feedback ?? "";
  const [text, setText] = useState(saved);
  const setOpen = useContext(FeedbackDialogOpen);
  useEffect(() => {
    setOpen(true);
    return () => setOpen(false);
  }, [setOpen]);
  // Said, not cut short: maxLength would silently drop the end of a pasted email.
  const over = Array.from(text).length - MAX_LENGTH;
  return (
    <Modal
      opened
      onClose={onClose}
      title={title}
      size="lg"
      // While saving, nothing closes it: if the save fails, what you typed is still here.
      closeOnEscape={!loading}
      closeOnClickOutside={!loading}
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
          value={text}
          error={
            over > 0
              ? t("rejection.tooLong", { count: over, limit: formatNumber(MAX_LENGTH, i18n.language) })
              : undefined
          }
          onChange={(e) => setText(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={loading}>
            {t("common:actions.cancel")}
          </Button>
          <Button
            loading={loading}
            disabled={over > 0 || (needsChange && text === saved)}
            onClick={() => onSave(text)}
          >
            {confirm}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Moving to Rejected, with their feedback if they gave any. Cancel, and it doesn't move. */
export function RejectModal({
  app,
  stage,
  onMoved,
  onClose,
}: {
  app: FeedbackApplication;
  stage: string; // Rejected's name as the API sent it
  onMoved?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("applications");
  const move = useMoveApplication();
  const name = stageName({ id: REJECTED, name: stage });
  return (
    <FeedbackModal
      app={app}
      title={t("rejection.moveTitle", { stage: name })}
      hint={app.rejection_feedback ? t("rejection.moveAgainHint") : t("rejection.moveHint")}
      confirm={t("rejection.move", { stage: name })}
      loading={move.isPending}
      onClose={onClose}
      onSave={(text) =>
        move.mutate(
          {
            id: app.id,
            to_stage: REJECTED,
            stageName: stage,
            // Emptying what was there clears it. With nothing to say or clear it's left out, so a
            // server too old to know about feedback still takes the move.
            rejectionFeedback: text.trim() || app.rejection_feedback ? text : undefined,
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
 * What they said, as written, with Add or Edit. Shown at Rejected, and wherever it has since moved
 * if there's feedback (the API keeps it through an undo or a reopening).
 */
export function RejectionFeedback({ app }: { app: ApplicationDetail }) {
  const { t } = useTranslation(["applications", "common"]);
  const save = useSaveRejectionFeedback();
  const [editing, setEditing] = useState(false);
  const feedback = app.rejection_feedback;
  // undefined: a server too old to keep it.
  if (feedback === undefined || (!feedback && app.stage !== REJECTED)) return null;
  return (
    <Paper withBorder p="sm" radius="md" role="group" aria-label={t("rejection.title")}>
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" fw={600}>
          {t("rejection.title")}
        </Text>
        <Button
          size="compact-xs"
          variant="light"
          aria-label={feedback ? t("rejection.editNamed") : t("rejection.addNamed")}
          onClick={() => setEditing(true)}
        >
          {feedback ? t("rejection.edit") : t("rejection.add")}
        </Button>
      </Group>
      {/* A pasted email can be long: it mustn't push the rest of the application off the screen. */}
      <Spoiler maxHeight={200} mt={4} showLabel={t("rejection.showAll")} hideLabel={t("rejection.showLess")}>
        <Text
          size="sm"
          c={feedback ? undefined : "dimmed"}
          style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
        >
          {feedback || t("rejection.none")}
        </Text>
      </Spoiler>
      {editing && (
        <FeedbackModal
          app={app}
          title={feedback ? t("rejection.editNamed") : t("rejection.addNamed")}
          hint={feedback ? t("rejection.editHint") : t("rejection.addHint")}
          confirm={t("common:actions.save")}
          needsChange
          loading={save.isPending}
          onClose={() => setEditing(false)}
          onSave={(text) =>
            save.mutate({ id: app.id, feedback: text }, { onSuccess: () => setEditing(false) })
          }
        />
      )}
    </Paper>
  );
}

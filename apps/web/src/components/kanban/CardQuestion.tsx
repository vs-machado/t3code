import { useState } from "react";
import { useGT } from "gt-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  derivePendingThreadRequests,
  seedUserInputDraftAnswers,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  buildPendingUserInputAnswers,
  togglePendingUserInputOptionSelection,
  setPendingUserInputCustomAnswer,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { useQuietThreadProjection } from "~/state/entities";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { threadEnvironment } from "~/state/threads";
import { derivePendingUserInputs, type PendingUserInput } from "~/session-logic";
import { Popover, PopoverTrigger, PopoverPopup } from "../ui/popover";
import { Button } from "../ui/button";
import { field } from "./TaskSettings";

export function CardQuestion({
  threadRef,
  disabled,
}: {
  threadRef: ScopedThreadRef;
  disabled: boolean;
}) {
  const gt = useGT();
  const projection = useQuietThreadProjection(threadRef)?.projection;
  const request =
    projection && derivePendingUserInputs(derivePendingThreadRequests(projection).userInputs)[0];
  return (
    <Popover key={request?.requestId ?? "loading"}>
      <PopoverTrigger
        openOnHover
        delay={160}
        closeDelay={400}
        aria-label={gt`Pending question`}
        className="absolute right-2 top-2 grid size-7 cursor-pointer place-items-center"
      >
        <span className="grid size-5 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
          ?
        </span>
      </PopoverTrigger>
      <PopoverPopup width="md" align="end" initialFocus={false}>
        {request ? (
          <Answer
            request={request}
            threadRef={threadRef}
            disabled={disabled || request.responseCapability === "not_resumable"}
          />
        ) : (
          <p className="px-4 text-sm">{gt`Loading question…`}</p>
        )}
      </PopoverPopup>
    </Popover>
  );
}

function Answer({
  threadRef,
  request,
  disabled,
}: {
  threadRef: ScopedThreadRef;
  request: PendingUserInput;
  disabled: boolean;
}) {
  const gt = useGT();
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const [draft, setDraft] = useState<Record<string, PendingUserInputDraftAnswer>>(() =>
    seedUserInputDraftAnswers(request.questions, {}),
  );
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const answers = buildPendingUserInputAnswers(request.questions, draft);
  const submit = async () => {
    if (!answers || sending || disabled) return;
    setSending(true);
    setFailed(false);
    try {
      const result = await respond({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, requestId: request.requestId, answers },
      });
      if (result._tag === "Success") return;
    } catch {}
    setFailed(true);
    setSending(false);
  };
  return (
    <div className="grid max-h-[60dvh] gap-3 overflow-y-auto px-4 text-sm">
      {request.questions.map((q) => (
        <fieldset key={q.id} disabled={sending || disabled} className="grid min-w-0 gap-2">
          <legend className="mb-2 font-medium wrap-anywhere">{q.question}</legend>
          {q.options.map((o) => {
            const value = o.value ?? o.label;
            return (
              <label
                key={value}
                className="flex cursor-pointer items-start gap-2 rounded-md p-1 hover:bg-muted"
              >
                <input
                  className="mt-1"
                  type={q.multiSelect ? "checkbox" : "radio"}
                  name={q.id}
                  checked={draft[q.id]?.selectedOptionValues?.includes(value) ?? false}
                  onChange={() =>
                    setDraft({
                      ...draft,
                      [q.id]: togglePendingUserInputOptionSelection(q, draft[q.id], value),
                    })
                  }
                />
                <span className="min-w-0 wrap-anywhere">
                  {o.label}
                  {o.description && o.description !== o.label && (
                    <span className="block text-xs text-muted-foreground">{o.description}</span>
                  )}
                </span>
              </label>
            );
          })}
          {q.allowCustomAnswer !== false && (
            <textarea
              rows={2}
              className={field}
              aria-label={gt`Custom answer`}
              placeholder={gt`Custom answer`}
              value={draft[q.id]?.customAnswer ?? ""}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  [q.id]: setPendingUserInputCustomAnswer(q, draft[q.id], e.target.value),
                })
              }
            />
          )}
        </fieldset>
      ))}
      {failed && (
        <p
          role="alert"
          className="text-destructive"
        >{gt`Could not send. Check the question in the chat.`}</p>
      )}
      <Button disabled={!answers || disabled || sending} onClick={() => void submit()}>
        {sending ? gt`Sending…` : gt`Send answer`}
      </Button>
    </div>
  );
}

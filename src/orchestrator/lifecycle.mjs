import { writeHandoff } from "../../skills/scripts/handoff.mjs";
import {
  buildValidationFailureMessage,
  normalizeSignature,
  shouldEscalateFreshWorker,
} from "./escalation.mjs";

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Determine whether the validation gate can be safely skipped.
 * Returns true only if all four values are non-empty strings and head/base match exactly.
 * @param {{ validatedHead?: string, currentHead?: string, validatedBaseHead?: string, currentBaseHead?: string }} input
 * @returns {boolean}
 */
export function shouldSkipGate({
  validatedHead,
  currentHead,
  validatedBaseHead,
  currentBaseHead,
} = {}) {
  return (
    isNonEmptyString(validatedHead) &&
    isNonEmptyString(currentHead) &&
    isNonEmptyString(validatedBaseHead) &&
    isNonEmptyString(currentBaseHead) &&
    validatedHead === currentHead &&
    validatedBaseHead === currentBaseHead
  );
}

/**
 * Execute an attempt + validation gate loop with repeated-error escalation.
 * If the same error signature repeats >= 2x, writes HANDOFF.json (when handoffPath is provided)
 * with an eliminated hypothesis and recommends spawning a fresh worker.
 * @param {{
 *   task: { id?: string, title?: string, branch?: string },
 *   runAttempt: (ctx: { task: object, attempt: number, previousSignatures: string[] }) => Promise<any>,
 *   runGate?: (ctx: { task: object, attempt: number, attemptResult: any }) => Promise<any>,
 *   maxRetries?: number,
 *   handoffPath?: string,
 * }} options
 */
export async function runWithEscalation({
  task = {},
  runAttempt,
  runGate,
  maxRetries = 2,
  handoffPath,
} = {}) {
  if (typeof runAttempt !== "function") {
    throw new Error("runAttempt must be a function");
  }

  const taskId = task?.id ?? "unknown";
  const maxAttempts = Math.max(1, maxRetries + 1);
  const signatures = [];
  let lastErrorSignature = null;
  let lastMessage = "";
  let lastGateVerdict = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let rawSignature = "";
    let checkName = "gate";
    let details = "";
    let gateVerdict = null;

    try {
      const attemptResult = await runAttempt({
        task,
        attempt,
        previousSignatures: [...signatures],
      });

      gateVerdict = runGate
        ? await runGate({ task, attempt, attemptResult })
        : { ok: true };
      lastGateVerdict = gateVerdict;

      if (gateVerdict?.ok === true || gateVerdict?.verdict === "pass") {
        return {
          ok: true,
          attempts: attempt,
          escalated: false,
          freshWorkerRecommended: false,
          lastErrorSignature,
          message: "validation passed",
          gateVerdict,
        };
      }

      rawSignature =
        gateVerdict?.signature ??
        gateVerdict?.error ??
        gateVerdict?.message ??
        "gate-failed";
      checkName = gateVerdict?.checkName ?? "gate";
      details = gateVerdict?.details ?? "";
    } catch (err) {
      rawSignature = err?.message ?? String(err);
      checkName = "attempt";
      gateVerdict = { ok: false, error: rawSignature };
      lastGateVerdict = gateVerdict;
    }

    const previousSignatures = [...signatures];
    const normalized = normalizeSignature(rawSignature);
    if (normalized) {
      signatures.push(normalized);
      lastErrorSignature = normalized;
    }

    const failure = buildValidationFailureMessage({
      taskId,
      checkName,
      signature: rawSignature,
      previousSignatures,
      details,
    });
    lastMessage = failure.message;

    const escalation = shouldEscalateFreshWorker(signatures);
    if (escalation.escalate) {
      if (handoffPath) {
        writeHandoff(handoffPath, {
          goal: task?.title ?? taskId,
          status: "escalated",
          branch: task?.branch ?? "main",
          nextStep:
            "Spawn a fresh worker and apply Attack the Premise before retrying.",
          lastErrorSignature: escalation.signature,
          attempts: attempt,
          eliminated: [
            {
              hypothesis: `Retrying the current approach for ${taskId}`,
              evidence: `Identical error signature repeated ${escalation.count}x: ${escalation.signature}`,
            },
          ],
        });
      }

      return {
        ok: false,
        attempts: attempt,
        escalated: true,
        freshWorkerRecommended: true,
        lastErrorSignature: escalation.signature,
        message: failure.message,
        gateVerdict,
      };
    }
  }

  return {
    ok: false,
    attempts: maxAttempts,
    escalated: false,
    freshWorkerRecommended: false,
    lastErrorSignature,
    message: lastMessage,
    gateVerdict: lastGateVerdict,
  };
}

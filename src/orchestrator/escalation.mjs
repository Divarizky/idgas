/**
 * Normalize an error message/signature for repeat detection.
 * Collapses volatile whitespace and trims length.
 * @param {string} signature
 * @returns {string}
 */
export function normalizeSignature(signature) {
  if (typeof signature !== "string") return "";
  return signature.trim().replace(/\s+/g, " ").slice(0, 240);
}

/**
 * Determine whether a task should escalate to a fresh worker.
 * Triggers when an identical normalized error signature occurs >= 2 times.
 * @param {string[]} signatures
 * @returns {{ escalate: boolean, signature: string | null, count: number, recommendation: string | null }}
 */
export function shouldEscalateFreshWorker(signatures = []) {
  if (!Array.isArray(signatures) || signatures.length === 0) {
    return { escalate: false, signature: null, count: 0, recommendation: null };
  }

  const counts = new Map();
  let worstSig = null;
  let worstCount = 0;

  for (const raw of signatures) {
    const sig = normalizeSignature(raw);
    if (!sig) continue;
    const next = (counts.get(sig) ?? 0) + 1;
    counts.set(sig, next);
    if (next > worstCount) {
      worstCount = next;
      worstSig = sig;
    }
  }

  if (worstCount >= 2) {
    return {
      escalate: true,
      signature: worstSig,
      count: worstCount,
      recommendation:
        "Spawn a fresh worker with a clean context and apply Attack the Premise before retrying.",
    };
  }

  return {
    escalate: false,
    signature: worstSig,
    count: worstCount,
    recommendation: null,
  };
}

/**
 * Build a concise validation failure message, appending fresh-worker +
 * Attack the Premise guidance when the same error signature repeats >= 2x.
 * @param {{ taskId?: string, checkName?: string, signature?: string, previousSignatures?: string[], details?: string }} [input]
 * @returns {{ message: string, escalate: boolean, count: number }}
 */
export function buildValidationFailureMessage(input = {}) {
  const {
    taskId = "unknown",
    checkName = "validation",
    signature = "",
    previousSignatures = [],
    details = "",
  } = input;

  const allSignatures = [...previousSignatures, signature].filter(Boolean);
  const verdict = shouldEscalateFreshWorker(allSignatures);
  const lines = [
    `[validation-failed] task=${taskId} check=${checkName}`,
  ];
  if (signature) {
    lines.push(`signature: ${normalizeSignature(signature)}`);
  }
  if (details) {
    lines.push(`details: ${details}`);
  }
  if (verdict.escalate) {
    lines.push(
      `escalation: fresh-worker recommended (signature repeated ${verdict.count}x)`
    );
    lines.push(
      "action: Attack the Premise — question assumptions in the current plan/context before starting a fresh worker."
    );
  }

  return {
    message: lines.join("\n"),
    escalate: verdict.escalate,
    count: verdict.count,
  };
}

import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {
  atomicWriteFile,
  readChannelFile,
  validateTaskId,
  writeChannelFile,
} from "./channel.mjs";

export const EVENT_REASONS = Object.freeze([
  "ready",
  "failed",
  "validation-failed",
  "needs-decision",
  "stall",
  "dropped",
  "steer",
]);

function eventsPath(rootDir) {
  return path.join(rootDir ?? process.cwd(), ".idgas", "events.jsonl");
}

async function readAllEvents(rootDir) {
  try {
    const raw = await readFile(eventsPath(rootDir), "utf8");
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (err) {
    if (err?.code === "ENOENT") return [];
    throw err;
  }
}

async function appendInboxLine({ rootDir, taskId, channelDir, line }) {
  if (channelDir) {
    const inboxPath = path.join(channelDir, "INBOX.md");
    let existing = "";
    try {
      existing = await readFile(inboxPath, "utf8");
    } catch (err) {
      if (err?.code !== "ENOENT") throw err;
    }
    const next = existing ? `${existing.replace(/\n?$/, "\n")}${line}\n` : `${line}\n`;
    await atomicWriteFile(inboxPath, next);
    return inboxPath;
  }

  let existing = "";
  try {
    existing = await readChannelFile(taskId, "INBOX.md", { cwd: rootDir });
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }
  const next = existing ? `${existing.replace(/\n?$/, "\n")}${line}\n` : `${line}\n`;
  const res = await writeChannelFile(taskId, "INBOX.md", next, { cwd: rootDir });
  return res.path;
}

/**
 * Append a new event to .idgas/events.jsonl and return the created event record.
 * @param {{ rootDir?: string, taskId: string, reason: string, message?: string, meta?: object }} input
 * @returns {Promise<object>}
 */
export async function emitEvent({
  rootDir,
  taskId,
  reason,
  message = "",
  meta = {},
}) {
  const safeId = validateTaskId(taskId);
  if (!EVENT_REASONS.includes(reason)) {
    throw new Error(
      `Invalid event reason "${reason}". Allowed: ${EVENT_REASONS.join(", ")}`
    );
  }

  const event = {
    id: crypto.randomUUID(),
    taskId: safeId,
    reason,
    message: String(message ?? ""),
    meta: meta && typeof meta === "object" ? meta : {},
    createdAt: new Date().toISOString(),
    acked: false,
  };

  const filePath = eventsPath(rootDir);
  await mkdir(path.dirname(filePath), { recursive: true });
  await appendFile(filePath, `${JSON.stringify(event)}\n`, "utf8");
  return event;
}

/**
 * List events from .idgas/events.jsonl, optionally filtered by unacked or taskId.
 * @param {{ rootDir?: string, unacked?: boolean, taskId?: string }} [opts]
 * @returns {Promise<object[]>}
 */
export async function listEvents({ rootDir, unacked, taskId } = {}) {
  const events = await readAllEvents(rootDir);
  return events.filter((ev) => {
    if (unacked === true && ev.acked) return false;
    if (taskId !== undefined && ev.taskId !== taskId) return false;
    return true;
  });
}

/**
 * Mark an event as acknowledged using an atomic rewrite of .idgas/events.jsonl.
 * @param {{ rootDir?: string, eventId: string }} input
 * @returns {Promise<object>}
 */
export async function ackEvent({ rootDir, eventId }) {
  if (typeof eventId !== "string" || eventId.trim() === "") {
    throw new Error("eventId must be a non-empty string");
  }

  const events = await readAllEvents(rootDir);
  const idx = events.findIndex((ev) => ev.id === eventId);
  if (idx === -1) {
    throw new Error(`Event "${eventId}" not found`);
  }

  const updated = { ...events[idx], acked: true };
  events[idx] = updated;
  const serialized = events.map((ev) => JSON.stringify(ev)).join("\n") + "\n";
  await atomicWriteFile(eventsPath(rootDir), serialized);
  return updated;
}

/**
 * Append a steer message to the task INBOX.md and emit a "steer" event.
 * @param {{ rootDir?: string, taskId: string, message: string, channelDir?: string }} input
 * @returns {Promise<object>}
 */
export async function steerTask({ rootDir, taskId, message, channelDir }) {
  const safeId = validateTaskId(taskId);
  const text = String(message ?? "").trim();
  if (!text) {
    throw new Error("message must be a non-empty string");
  }

  const ts = new Date().toISOString();
  await appendInboxLine({
    rootDir,
    taskId: safeId,
    channelDir,
    line: `[${ts}] [steer] ${text}`,
  });

  return emitEvent({
    rootDir,
    taskId: safeId,
    reason: "steer",
    message: text,
  });
}

/**
 * Answer a pending decision for a task, writing to INBOX.md and emitting an event.
 * @param {{ rootDir?: string, taskId: string, answer: string, userFacing: boolean, channelDir?: string }} input
 * @returns {Promise<object>}
 */
export async function answerDecision({
  rootDir,
  taskId,
  answer,
  userFacing,
  channelDir,
}) {
  if (typeof userFacing !== "boolean") {
    throw new TypeError("userFacing must be a boolean");
  }
  const safeId = validateTaskId(taskId);
  const text = String(answer ?? "").trim();
  if (!text) {
    throw new Error("answer must be a non-empty string");
  }

  const ts = new Date().toISOString();
  await appendInboxLine({
    rootDir,
    taskId: safeId,
    channelDir,
    line: `[${ts}] [decision] (userFacing=${userFacing}) ${text}`,
  });

  return emitEvent({
    rootDir,
    taskId: safeId,
    reason: "needs-decision",
    message: text,
    meta: { userFacing, type: "decision-answer" },
  });
}

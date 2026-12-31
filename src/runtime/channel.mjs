import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export const CHANNEL_FILES = Object.freeze([
  "BRIEF.md",
  "STATUS",
  "INBOX.md",
  "REPORT.md",
]);

const TASK_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

/**
 * Validate a taskId so it cannot perform path traversal or contain separators.
 * @param {unknown} taskId
 * @returns {string}
 */
export function validateTaskId(taskId) {
  if (typeof taskId !== "string" || taskId.trim() === "") {
    throw new Error("taskId must be a non-empty string");
  }
  const trimmed = taskId.trim();
  if (
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    trimmed.includes("\0") ||
    !TASK_ID_RE.test(trimmed)
  ) {
    throw new Error(
      `Invalid taskId "${taskId}": must match ${TASK_ID_RE} without path separators or traversal`
    );
  }
  return trimmed;
}

/**
 * Resolve the channel directory for a given taskId safely within baseDir.
 * @param {string} baseDir
 * @param {string} taskId
 * @returns {string}
 */
export function resolveChannelDir(baseDir, taskId) {
  const safeId = validateTaskId(taskId);
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, safeId);
  const rel = path.relative(root, resolved);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Channel path for "${safeId}" escapes base directory "${root}"`);
  }
  return resolved;
}

/**
 * Atomically write a UTF-8 file using a temp sibling and rename.
 * @param {string} filePath
 * @param {string} content
 */
export async function atomicWriteFile(filePath, content) {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const suffix = crypto.randomBytes(6).toString("hex");
  const tmpPath = `${filePath}.${process.pid}.${suffix}.tmp`;
  await writeFile(tmpPath, content, "utf8");
  await rename(tmpPath, filePath);
}

function defaultBaseDir(opts = {}) {
  return opts.channelRoot ?? path.join(opts.cwd ?? process.cwd(), ".idgas", "channels");
}

function assertAllowedChannelFile(filename) {
  if (!CHANNEL_FILES.includes(filename)) {
    throw new Error(
      `Invalid channel file "${filename}". Allowed: ${CHANNEL_FILES.join(", ")}`
    );
  }
}

/**
 * Initialize a ZTP channel directory for a task with default files.
 * @param {string} taskId
 * @param {{ cwd?: string, channelRoot?: string, brief?: string, status?: string, inbox?: string, report?: string }} [opts]
 * @returns {Promise<{ taskId: string, dir: string, files: Record<string, string> }>}
 */
export async function initChannel(taskId, opts = {}) {
  const safeId = validateTaskId(taskId);
  const dir = resolveChannelDir(defaultBaseDir(opts), safeId);
  await mkdir(dir, { recursive: true });

  const defaults = {
    "BRIEF.md": opts.brief ?? `# Task ${safeId}\n`,
    STATUS: opts.status ?? "pending\n",
    "INBOX.md": opts.inbox ?? "",
    "REPORT.md": opts.report ?? "",
  };

  const files = {};
  for (const name of CHANNEL_FILES) {
    const filePath = path.join(dir, name);
    await atomicWriteFile(filePath, defaults[name]);
    files[name] = filePath;
  }

  return { taskId: safeId, dir, files };
}

/**
 * Read a single file from a task channel.
 * @param {string} taskId
 * @param {string} filename
 * @param {{ cwd?: string, channelRoot?: string }} [opts]
 * @returns {Promise<string>}
 */
export async function readChannelFile(taskId, filename, opts = {}) {
  assertAllowedChannelFile(filename);
  const dir = resolveChannelDir(defaultBaseDir(opts), taskId);
  return readFile(path.join(dir, filename), "utf8");
}

/**
 * Write a single file to a task channel atomically.
 * @param {string} taskId
 * @param {string} filename
 * @param {string} content
 * @param {{ cwd?: string, channelRoot?: string }} [opts]
 * @returns {Promise<{ path: string, bytes: number }>}
 */
export async function writeChannelFile(taskId, filename, content, opts = {}) {
  assertAllowedChannelFile(filename);
  const dir = resolveChannelDir(defaultBaseDir(opts), taskId);
  const filePath = path.join(dir, filename);
  await atomicWriteFile(filePath, content);
  return { path: filePath, bytes: Buffer.byteLength(content, "utf8") };
}

/**
 * Read all ZTP channel files for a task.
 * @param {string} taskId
 * @param {{ cwd?: string, channelRoot?: string }} [opts]
 * @returns {Promise<{ taskId: string, dir: string, content: Record<string, string> }>}
 */
export async function readChannel(taskId, opts = {}) {
  const safeId = validateTaskId(taskId);
  const dir = resolveChannelDir(defaultBaseDir(opts), safeId);
  const content = {};
  for (const name of CHANNEL_FILES) {
    content[name] = await readFile(path.join(dir, name), "utf8");
  }
  return { taskId: safeId, dir, content };
}

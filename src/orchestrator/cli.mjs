#!/usr/bin/env node
import crypto from "node:crypto";
import path from "node:path";
import { createNativeWorktreeBackend } from "../backend/native-worktree.mjs";
import { initChannel, readChannel, validateTaskId } from "./channel.mjs";
import { ackEvent, listEvents, steerTask } from "./events.mjs";
import { collectGarbage, reapOrphanProcesses } from "./gc.mjs";
import { normalizeBranchName } from "./scope.mjs";
import { createTask, getTask, listTasks } from "./tasks.mjs";

const USAGE = `Usage: idgas <command> [options]

Global options:
  --json                 Output single JSON value
  --root <dir>           Workspace root directory (default: process.cwd())
  --help                 Show this help message

Commands:
  help                   Show this help message
  task create --title <t> [--type <type>] [--branch <b>] [--depends-on <csv>] [--write-scope <csv>]
  task list [--state <s>]
  task show <taskId>
  events list [--unacked] [--task <taskId>]
  events ack <eventId>
  steer <taskId> <message>
  handoff <taskId>
  drop <taskId> [--confirm] [--base <branch>]
  gc [--apply]           Run garbage collection (default: dry-run)
  reap [--apply]         Reap orphan/stale worker PID records (default: dry-run)
`;

function parseArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token === "-h" || token === "--help") {
      flags.help = true;
      continue;
    }
    if (token === "--json") {
      flags.json = true;
      continue;
    }
    if (token === "--unacked") {
      flags.unacked = true;
      continue;
    }
    if (token === "--confirm") {
      flags.confirm = true;
      continue;
    }
    if (token === "--apply") {
      flags.apply = true;
      continue;
    }
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith("--")) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i++;
        }
      }
      continue;
    }
    positionals.push(token);
  }

  return { positionals, flags };
}

function splitCsv(value) {
  if (!value || typeof value !== "string") return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function makeTaskId(title) {
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString("hex");
  return slug ? `${slug}-${suffix}` : `task-${suffix}`;
}

function printResult(data, text, asJson) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  } else {
    process.stdout.write(`${text}\n`);
  }
}

function formatTasksTable(tasks) {
  if (tasks.length === 0) return "No tasks found.";
  return tasks
    .map((t) => `${t.id}\t${t.state}\t${t.title}`)
    .join("\n");
}

function formatEventsList(events) {
  if (events.length === 0) return "No events found.";
  return events
    .map((e) => {
      const ack = e.acked || e.ackedAt ? "acked" : "unacked";
      const taskId = e.taskId ?? "-";
      const type = e.type ?? "event";
      const msg = e.message ?? e.summary ?? "";
      return `${e.id ?? "-"}\t${ack}\t${taskId}\t${type}\t${msg}`;
    })
    .join("\n");
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const asJson = Boolean(flags.json);
  const root = flags.root ? path.resolve(String(flags.root)) : process.cwd();
  const opts = { cwd: root };

  const [cmd, sub, ...rest] = positionals;

  if (flags.help || !cmd || cmd === "help") {
    printResult({ usage: USAGE.trim() }, USAGE.trimEnd(), asJson);
    return;
  }

  if (cmd === "task") {
    if (sub === "create") {
      const title = typeof flags.title === "string" ? flags.title.trim() : "";
      if (!title) {
        throw new Error("Missing required flag: --title <title>");
      }
      const id =
        typeof flags.id === "string" && flags.id.trim()
          ? validateTaskId(flags.id)
          : makeTaskId(title);
      const rawBranch =
        typeof flags.branch === "string" && flags.branch.trim()
          ? flags.branch.trim()
          : null;
      const branch = rawBranch ? normalizeBranchName(rawBranch) : null;
      const metadata = {
        type: typeof flags.type === "string" ? flags.type.trim() : "task",
        branch,
        dependsOn: splitCsv(flags["depends-on"]),
        writeScope: splitCsv(flags["write-scope"]),
      };
      const task = await createTask({ id, title, metadata }, opts);
      await initChannel(id, { ...opts, brief: `# ${title}\n` });
      printResult(task, `Created task ${task.id} (${task.state}): ${task.title}`, asJson);
      return;
    }

    if (sub === "list") {
      const state = typeof flags.state === "string" ? flags.state.trim() : undefined;
      const tasks = await listTasks({ ...opts, state });
      printResult({ tasks }, formatTasksTable(tasks), asJson);
      return;
    }

    if (sub === "show") {
      const taskId = rest[0];
      if (!taskId) {
        throw new Error("Usage: idgas task show <taskId>");
      }
      const task = await getTask(taskId, opts);
      if (!task) {
        throw new Error(`Task "${taskId}" not found`);
      }
      printResult(task, JSON.stringify(task, null, 2), asJson);
      return;
    }

    throw new Error(`Unknown task subcommand: ${sub ?? "(none)"}`);
  }

  if (cmd === "events") {
    if (sub === "list") {
      const events = await listEvents({
        ...opts,
        unackedOnly: Boolean(flags.unacked),
        unacked: Boolean(flags.unacked),
        taskId: typeof flags.task === "string" ? flags.task.trim() : undefined,
      });
      const list = Array.isArray(events) ? events : events?.events ?? [];
      printResult({ events: list }, formatEventsList(list), asJson);
      return;
    }

    if (sub === "ack") {
      const eventId = rest[0];
      if (!eventId) {
        throw new Error("Usage: idgas events ack <eventId>");
      }
      const result = await ackEvent(eventId, opts);
      printResult(result, `Acknowledged event ${eventId}`, asJson);
      return;
    }

    throw new Error(`Unknown events subcommand: ${sub ?? "(none)"}`);
  }

  if (cmd === "steer") {
    const taskId = sub;
    const message = rest.join(" ").trim();
    if (!taskId || !message) {
      throw new Error("Usage: idgas steer <taskId> <message>");
    }
    const result = await steerTask(taskId, message, opts);
    printResult(result, `Steered task ${taskId}: ${message}`, asJson);
    return;
  }

  if (cmd === "handoff") {
    const taskId = sub;
    if (!taskId) {
      throw new Error("Usage: idgas handoff <taskId>");
    }
    const task = await getTask(taskId, opts);
    if (!task) {
      throw new Error(`Task "${taskId}" not found`);
    }
    let channel = null;
    try {
      channel = await readChannel(taskId, opts);
    } catch {
      channel = null;
    }
    const backend = createNativeWorktreeBackend(opts);
    const result = await backend.handoff({
      taskId,
      summary: channel?.content?.["REPORT.md"]?.trim() || task.title,
      goal: task.title,
      branch: task.metadata?.branch ?? "HEAD",
      status: task.state,
    });
    printResult(result, `Handoff written for task ${taskId}: ${result.file}`, asJson);
    return;
  }

  if (cmd === "drop") {
    const taskId = sub;
    if (!taskId) {
      throw new Error("Usage: idgas drop <taskId> [--confirm] [--base <branch>]");
    }
    if (!flags.confirm) {
      throw new Error("Refusing to drop task without --confirm");
    }
    const task = await getTask(taskId, opts);
    const backend = createNativeWorktreeBackend(opts);
    const result = await backend.drop({
      taskId,
      branch: task?.metadata?.branch ?? null,
      baseBranch: typeof flags.base === "string" ? flags.base.trim() : null,
      confirm: true,
    });
    printResult(result, `Dropped task ${taskId}`, asJson);
    return;
  }

  if (cmd === "gc") {
    const dryRun = !flags.apply;
    const result = await collectGarbage({ ...opts, dryRun });
    const mode = dryRun ? "dry-run" : "apply";
    printResult(result, `GC (${mode}) completed.`, asJson);
    return;
  }

  if (cmd === "reap") {
    const dryRun = !flags.apply;
    const result = await reapOrphanProcesses({ rootDir: root, dryRun });
    const mode = dryRun ? "dry-run" : "apply";
    printResult(result, `Reap (${mode}) completed.`, asJson);
    return;
  }

  throw new Error(`Unknown command: ${cmd}. Run with --help for usage.`);
}

main().catch((err) => {
  const message = err?.message ?? String(err);
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
});

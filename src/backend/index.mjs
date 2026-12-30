import { createInlineBackend } from "./inline.mjs";
import { createNativeWorktreeBackend } from "./native-worktree.mjs";
import { createOrchestBackend } from "./orchest.mjs";
import {
  BACKEND_NAMES,
  assertBackendContract,
  validateBackendName,
} from "./types.mjs";

/**
 * List supported backend names.
 * @returns {string[]}
 */
export function listBackends() {
  return [...BACKEND_NAMES];
}

/**
 * Create a backend instance by name.
 * @param {string} [name="inline"]
 * @param {object} [opts={}]
 */
export function createBackend(name = "inline", opts = {}) {
  const validName = validateBackendName(name);
  let instance;
  switch (validName) {
    case "inline":
      instance = createInlineBackend(opts);
      break;
    case "orchest":
      instance = createOrchestBackend(opts);
      break;
    case "native-worktree":
      instance = createNativeWorktreeBackend(opts);
      break;
  }
  return assertBackendContract(instance);
}

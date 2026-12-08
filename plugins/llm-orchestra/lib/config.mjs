/**
 * llm-orchestra config: merge userConfig env > project file > home file > defaults.
 * Role values:
 *   "" | "auto" | "current"        -> this session's model
 *   "providerId/modelId[$level]"   -> ZCode session dispatch (CreateSession)
 *   { provider, model, instructions? } -> direct API dispatch
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROLE_KEYS = ["planner", "coder", "reviewer", "qa", "architect"];

export const DEFAULTS = Object.freeze({
  version: 1,
  dispatch: "session",
  roles: Object.freeze({
    planner: "",
    coder: "",
    reviewer: "",
    qa: "",
    architect: "",
  }),
  pipeline: Object.freeze({
    plan_first: true,
    review_loops: 1,
    require_review_pass: true,
    max_fix_iters: 2,
    icm: false,
  }),
  providers: Object.freeze({}),
});

export function envSetting(name, fallback = "") {
  const v = process.env[name];
  if (v == null) return fallback;
  // Unsubstituted ${user_config.*} placeholders mean "not configured".
  if (String(v).startsWith("${")) return fallback;
  const t = String(v).trim();
  if (!t) return fallback;
  return t;
}

export function configDir() {
  return process.env.ORCHESTRA_CONFIG_DIR || path.join(os.homedir(), ".llm-orchestra");
}
export function configPath() {
  return path.join(configDir(), "config.json");
}
export function logPath() {
  return path.join(configDir(), "log.jsonl");
}
export function projectConfigPath(cwd = process.cwd()) {
  return path.join(cwd, ".llm-orchestra.json");
}

function readJsonIfExists(file) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch (err) {
    if (err?.code === "ENOENT") return null;
    // Corrupt file: do not silently discard the user's config.
    const wrapped = new Error(`Cannot parse ${file}: ${err.message}`);
    wrapped.code = "ORCHESTRA_CONFIG_PARSE";
    throw wrapped;
  }
}

function isPlainObject(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

function mergeInto(base, patch) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    if (isPlainObject(v) && isPlainObject(out[k])) out[k] = mergeInto(out[k], v);
    else out[k] = v;
  }
  return out;
}

/** env (userConfig) wins over project file wins over home file wins over defaults. */
export function loadConfig(cwd = process.cwd()) {
  let cfg = structuredClone(DEFAULTS);
  cfg = mergeInto(cfg, readJsonIfExists(configPath()) || {});
  cfg = mergeInto(cfg, readJsonIfExists(projectConfigPath(cwd)) || {});

  // userConfig env overrides for the three core roles + qa + dispatch.
  const envMap = {
    planner: envSetting("ORCHESTRA_PLANNER"),
    coder: envSetting("ORCHESTRA_CODER"),
    reviewer: envSetting("ORCHESTRA_REVIEWER"),
    qa: envSetting("ORCHESTRA_QA"),
  };
  cfg.roles = cfg.roles || {};
  for (const [role, val] of Object.entries(envMap)) {
    if (val) cfg.roles[role] = val;
  }
  const d = envSetting("ORCHESTRA_DISPATCH");
  if (d) cfg.dispatch = d;

  if (!Array.isArray(cfg.pipeline) && !isPlainObject(cfg.pipeline)) cfg.pipeline = { ...DEFAULTS.pipeline };
  if (!isPlainObject(cfg.providers)) cfg.providers = {};
  if (!isPlainObject(cfg.roles)) cfg.roles = { ...DEFAULTS.roles };
  cfg.version = 1;
  return cfg;
}

export function saveConfig(patch, cwd = process.cwd()) {
  // Write the home config. Project file stays a manual override the user owns.
  const current = (() => {
    try {
      return readJsonIfExists(configPath()) || {};
    } catch {
      return {};
    }
  })();
  const next = mergeInto(mergeInto(structuredClone(DEFAULTS), current), patch || {});
  next.version = 1;
  fs.mkdirSync(configDir(), { recursive: true });
  const tmp = configPath() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, configPath());
  return next;
}

export function resetConfig() {
  try {
    fs.rmSync(configPath(), { force: true });
  } catch {
    /* already gone */
  }
  return structuredClone(DEFAULTS);
}

/** Resolve a role into a dispatch envelope. Never throws for an empty role. */
export function resolveRole(cfg, role) {
  const key = String(role || "").toLowerCase();
  const raw = cfg?.roles?.[key] ?? "";
  const base = { role: key, instructions: "" };

  if (key === "qa" && (!raw || raw === "auto" || raw === "current")) {
    // QA defaults to reviewer.
    const rev = cfg?.roles?.reviewer ?? "";
    if (rev && rev !== "auto" && rev !== "current") return resolveRole(cfg, "reviewer");
  }
  if (key === "architect" && (!raw || raw === "auto" || raw === "current")) {
    const plan = cfg?.roles?.planner ?? "";
    if (plan && plan !== "auto" && plan !== "current") return resolveRole(cfg, "planner");
  }

  if (!raw || raw === "auto" || raw === "current") {
    return { ...base, kind: "current", model: "" };
  }

  if (isPlainObject(raw)) {
    const provider = String(raw.provider || "").trim();
    const model = String(raw.model || "").trim();
    if (!provider || !model) {
      return { ...base, kind: "current", model: "", error: "ROLE_OBJECT_NEEDS_PROVIDER_AND_MODEL" };
    }
    return {
      ...base,
      kind: "api",
      provider,
      model,
      instructions: typeof raw.instructions === "string" ? raw.instructions : "",
    };
  }

  const model = String(raw).trim();
  return { ...base, kind: "session", model };
}

/** Strip secrets before sending config back over MCP. */
export function redactConfig(cfg) {
  const out = structuredClone(cfg);
  out.providers = out.providers || {};
  for (const [name, p] of Object.entries(out.providers)) {
    if (!isPlainObject(p)) continue;
    if (p.apiKey) {
      p.hasApiKey = true;
      p.apiKey = "(redacted)";
    }
    p.hasApiKey = Boolean(p.apiKey || (p.apiKeyEnv && process.env[p.apiKeyEnv]));
  }
  return out;
}

export function isConfigured(cfg) {
  const r = cfg?.roles || {};
  return Boolean(
    (r.planner && r.planner !== "auto" && r.planner !== "current") ||
      (r.coder && r.coder !== "auto" && r.coder !== "current") ||
      (r.reviewer && r.reviewer !== "auto" && r.reviewer !== "current"),
  );
}

export function appendLog(event) {
  try {
    fs.mkdirSync(configDir(), { recursive: true });
    const line = JSON.stringify({ ts: new Date().toISOString(), ...event }) + "\n";
    fs.appendFileSync(logPath(), line, "utf8");
    try {
      const st = fs.statSync(logPath());
      if (st.size > 1_000_000) fs.renameSync(logPath(), logPath() + ".old");
    } catch {
      /* not there yet */
    }
  } catch {
    /* logging must never break a run */
  }
}

export function readLog(limit = 20) {
  const file = logPath();
  let raw = "";
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const lines = raw.trim().split("\n").filter(Boolean);
  return lines.slice(-limit).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return { ts: "?", raw: line.slice(0, 200) };
    }
  });
}

#!/usr/bin/env node
/**
 * llm-orchestra MCP server (stdio, newline-delimited JSON-RPC 2.0).
 *
 * Tools:
 *   orchestra_config    get/set/reset role→model bindings and providers
 *   orchestra_suggest   pick planner/coder/reviewer from ListModels text
 *   orchestra_pipeline  build phase prompts + models for a task
 *   orchestra_ask       one-shot to a role (API now, or session envelope)
 *   orchestra_log       recent run metadata
 *   orchestra_providers ping configured API providers
 *
 * Default dispatch is ZCode sessions (CreateSession). API is optional.
 */
import readline from "node:readline";
import {
  ROLE_KEYS,
  appendLog,
  configPath,
  isConfigured,
  loadConfig,
  readLog,
  redactConfig,
  resetConfig,
  resolveRole,
  saveConfig,
} from "../lib/config.mjs";
import { buildPipeline, suggestBindings, parseListModels, familyOf } from "../lib/pipeline.mjs";
import { callApi, pingProvider } from "../lib/call.mjs";
import { icmInit, icmPipelineInfo, icmStatus } from "../lib/icm.mjs";

const VERSION = "0.1.0";

const TOOLS = [
  {
    name: "orchestra_config",
    description:
      "Get or set LLM Orchestra role bindings (which model plans / writes code / reviews). " +
      "Call with no arguments on first use. If `configured` is false, run ListModels then orchestra_suggest, then call this tool with `set`.",
    inputSchema: {
      type: "object",
      properties: {
        set: {
          type: "object",
          description:
            'Partial config to merge. Example: {"roles":{"planner":"account:zai-individual-coding-plan/GLM-5.4$max","coder":"new-provider-9/claude-sonnet-4-6","reviewer":"83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-terra"}}',
        },
        reset: { type: "boolean", description: "Delete the saved config and restore defaults." },
      },
    },
  },
  {
    name: "orchestra_suggest",
    description:
      "Suggest planner / coder / reviewer model ids from the text output of the ListModels host tool. " +
      "Reviewer prefers a different model family than coder.",
    inputSchema: {
      type: "object",
      properties: {
        models_text: { type: "string", description: "The full text returned by ListModels." },
      },
      required: ["models_text"],
    },
  },
  {
    name: "orchestra_pipeline",
    description:
      "Build the plan → code → review phases for a task: role, model, dispatch and filled-in prompts. " +
      "The calling agent executes the phases (CreateSession / WaitSessions / ReadSession, or orchestra_ask).",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "What to accomplish." },
        context: { type: "string", description: "Optional repo / file / constraint context to inline." },
        plan: { type: "string", description: "Existing plan (code / review modes)." },
        diff: { type: "string", description: "Existing diff (review mode)." },
        mode: {
          type: "string",
          enum: ["full", "plan", "code", "review"],
          description: "full = plan+code+review (default).",
        },
      },
      required: ["task"],
    },
  },
  {
    name: "orchestra_ask",
    description:
      "One-shot prompt to a role's model. If the role is bound to an API provider, return the reply now. " +
      "Otherwise return a session dispatch envelope: the caller must run CreateSession(model, prompt) → WaitSessions → ReadSession and use that reply. Never invent the reply.",
    inputSchema: {
      type: "object",
      properties: {
        role: {
          type: "string",
          enum: ROLE_KEYS,
          description: "planner | coder | reviewer | qa | architect",
        },
        prompt: { type: "string", description: "User/task prompt for that role." },
        system: { type: "string", description: "Optional extra system instructions." },
        timeout_ms: { type: "number", description: "API timeout (default 120000)." },
      },
      required: ["role", "prompt"],
    },
  },
  {
    name: "orchestra_log",
    description: "Recent orchestra run metadata (role, model, dispatch, ok, ms). No prompts.",
    inputSchema: { type: "object", properties: { limit: { type: "number", default: 20 } } },
  },
  {
    name: "orchestra_providers",
    description: "Ping configured API providers, or list them. Session dispatch does not need providers.",
    inputSchema: {
      type: "object",
      properties: {
        ping: { type: "string", description: "Provider name to ping. Omit to list." },
      },
    },
  },
  {
    name: "orchestra_icm_init",
    description:
      "Stamp a resumable ICM Pipeline workspace (01_plan / 02_code / 03_review) for an orchestra run. " +
      "Method vendored from RinDig/icm-architect (MIT). Does not run models.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "The pipeline task." },
        root: { type: "string", description: "Workspace dir. Default ./.icm" },
        force: { type: "boolean", description: "Restamp only if the target is already an ICM workspace or empty." },
      },
      required: ["task"],
    },
  },
  {
    name: "orchestra_icm_status",
    description: "Which ICM stage outputs and check.md verdicts exist on disk.",
    inputSchema: {
      type: "object",
      properties: { root: { type: "string", description: "Workspace dir. Default ./.icm" } },
    },
  },
  {
    name: "orchestra_form",
    description:
      "Build an AskUserQuestion payload so the user can set the goal and pick planner / coder / reviewer. " +
      "Pass the ListModels text. Then call AskUserQuestion with `questions` from the result, then orchestra_config set.",
    inputSchema: {
      type: "object",
      properties: {
        models_text: { type: "string", description: "Full ListModels output." },
        task: { type: "string", description: "Current task / goal text." },
        surface: {
          type: "string",
          enum: ["swarm", "qa", "fable", "smart", "generic"],
          description: "Which entry point is asking. Adjusts the Goal question.",
        },
      },
      required: ["models_text"],
    },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}
function sendResult(id, result) {
  send({ jsonrpc: "2.0", id, result });
}
function sendError(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function toolText(payload) {
  return {
    content: [{ type: "text", text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2) }],
  };
}

function errResult(message, code = "ORCHESTRA_ERROR") {
  return {
    content: [{ type: "text", text: JSON.stringify({ error: code, message }, null, 2) }],
    isError: true,
  };
}

function handleConfig(params = {}) {
  if (params.reset) {
    const cfg = resetConfig();
    return toolText({ ok: true, reset: true, config: redactConfig(cfg), configured: false });
  }
  if (params.set && typeof params.set === "object") {
    // Guard: unknown role keys are a typo, not a custom role.
    const wanted = params.set?.roles;
    if (wanted && typeof wanted === "object") {
      for (const k of Object.keys(wanted)) {
        if (!ROLE_KEYS.includes(k)) {
          return errResult(
            `Unknown role "${k}". Valid roles: ${ROLE_KEYS.join(", ")}`,
            "ORCHESTRA_BAD_ROLE",
          );
        }
      }
    }
    const cfg = saveConfig(params.set);
    appendLog({ tool: "orchestra_config", event: "set", configured: isConfigured(cfg) });
    return toolText({
      ok: true,
      configured: isConfigured(cfg),
      config: redactConfig(cfg),
      config_path: undefined,
    });
  }
  const cfg = loadConfig();
  return toolText({
    ok: true,
    configured: isConfigured(cfg),
    config: redactConfig(cfg),
    config_file: configPath(),
    next_if_unconfigured:
      "Call ListModels, pass its text to orchestra_suggest, then orchestra_config set.roles.",
  });
}

async function handleAsk(params) {
  const role = String(params.role || "").toLowerCase();
  if (!ROLE_KEYS.includes(role)) {
    return errResult(`Unknown role "${role}". Valid: ${ROLE_KEYS.join(", ")}`, "ORCHESTRA_BAD_ROLE");
  }
  const prompt = String(params.prompt || "");
  if (!prompt.trim()) return errResult("prompt is required", "ORCHESTRA_EMPTY_PROMPT");

  const cfg = loadConfig();
  const env = resolveRole(cfg, role);
  if (env.error) return errResult(env.error, "ORCHESTRA_ROLE_UNRESOLVED");

  if (env.kind === "current") {
    return errResult(
      `Role "${role}" is not bound to a model. Set it with orchestra_config set.roles.${role}.`,
      "ORCHESTRA_ROLE_UNBOUND",
    );
  }

  const promptFull = params.system ? `${params.system}\n\n${prompt}` : prompt;

  if (env.kind === "api") {
    try {
      const r = await callApi(cfg, { ...env, instructions: env.instructions || params.system }, prompt, {
        timeoutMs: Number(params.timeout_ms) || 120000,
      });
      appendLog({
        tool: "orchestra_ask",
        role,
        dispatch: "api",
        model: r.model,
        ok: true,
        ms: r.ms,
        prompt_chars: prompt.length,
        reply_chars: r.text.length,
      });
      return toolText({
        dispatch: "api",
        role,
        model: r.model,
        text: r.text,
        ms: r.ms,
      });
    } catch (e) {
      appendLog({ tool: "orchestra_ask", role, dispatch: "api", ok: false, error: e.message });
      return errResult(e.message, "ORCHESTRA_API_FAIL");
    }
  }

  // session dispatch: hand the caller a complete envelope, do not fake a reply
  appendLog({
    tool: "orchestra_ask",
    role,
    dispatch: "session",
    model: env.model,
    ok: true,
    prompt_chars: prompt.length,
  });
  return toolText({
    dispatch: "session",
    role,
    model: env.model,
    action:
      "Create a ZCode session on this model with this prompt, wait, then read the reply. Do not invent the reply.",
    steps: [
      `CreateSession({ model: ${JSON.stringify(env.model)}, prompt: <this prompt>, project: <current project> })`,
      "WaitSessions for that operation",
      "ReadSession(view: 'messages' or 'summary') and use the assistant text as the reply",
    ],
    prompt: promptFull,
  });
}

function topByRole(models_text, lockedRoles = {}) {
  const models = parseListModels(models_text);
  const hints = {
    planner: [/glm-5\.4/i, /gpt-5\.6-terra/i, /claude-opus/i, /gemini-4-hydrogen-high/i, /deepseek-v4/i],
    coder: [/claude-sonnet/i, /glm-5\.4/i, /glm-5\.3-flashx/i, /gpt-5\.6/i, /deepseek/i, /mimo/i],
    reviewer: [/gpt-5/i, /claude-opus/i, /gemini/i, /grok/i],
  };
  const pick = (role) => {
    const lockedId = String(lockedRoles?.[role] || "");
    const scored = models
      .map((m) => {
        let s = 0;
        hints[role].forEach((re, i) => {
          if (re.test(m.id)) s += hints[role].length - i;
        });
        if (lockedId.includes(m.id)) s += 10;
        if (m.current) s += 1;
        return { id: m.id, level: m.defaultLevel, s };
      })
      .sort((a, b) => b.s - a.s);
    const out = [];
    for (const m of scored) {
      const label = /max|high|xhigh/.test(m.level) && !m.id.includes("$") ? `${m.id}$${m.level}` : m.id;
      if (!out.some((x) => x.id === m.id)) out.push({ id: label, level: m.level });
      if (out.length >= 4) break;
    }
    return out;
  };
  return {
    planner: pick("planner"),
    coder: pick("coder"),
    reviewer: pick("reviewer"),
  };
}

function buildForm(args = {}) {
  const text = String(args.models_text || "");
  const task = String(args.task || "").slice(0, 200);
  const surface = String(args.surface || "generic");
  let locked = {};
  try {
    locked = loadConfig().roles || {};
  } catch {
    locked = {};
  }
  const tops = text.trim() ? topByRole(text, locked) : null;
  const opt = (role, fallbackLabel) => {
    const list = tops?.[role]?.length ? tops[role] : [{ id: locked[role] || fallbackLabel, level: "" }];
    return list.slice(0, 4).map((m, i) => ({
      label: i === 0 ? `${m.id} (Recommended)` : m.id,
      description:
        i === 0
          ? `Locked / best-fit ${role} on this host. Family: ${familyOf(m.id)}.`
          : `Alternative ${role}. Family: ${familyOf(m.id)}.`,
    }));
  };
  const goalLine = task ? `Task: ${task}` : "No task text yet; type the goal as Other.";
  const goalOptions = {
    swarm: [
      { label: "Propose a Swarmstorm run (Recommended)", description: goalLine },
      { label: "ICM stages + Swarmstorm workers", description: "Disk state per stage; workers write into stage output/." },
      { label: "In-chat only (no multi-model)", description: "Skip orchestra dispatch; current model does the work." },
      { label: "Re-suggest split from ListModels", description: "Ignore the lock and re-pick planner/coder/reviewer." },
    ],
    qa: [
      { label: "Run QA / review now (Recommended)", description: goalLine },
      { label: "Build or update a verifier", description: "Walk the running product; write the verify skill." },
      { label: "Ship-audit (blockers first)", description: "Full delivery audit with the reviewer as lead." },
      { label: "In-chat review only", description: "No multi-model dispatch." },
    ],
    fable: [
      { label: "Proceed after boost (Recommended)", description: goalLine },
      { label: "ICM resumable workspace", description: "Stamp ./.icm before implement." },
      { label: "Swarmstorm if the work splits", description: "Parallel builders after the form." },
      { label: "In-chat only", description: "Skip multi-model." },
    ],
    smart: [
      { label: "Proceed with PLAN (Recommended)", description: goalLine },
      { label: "ICM resumable workspace", description: "Stamp ./.icm and run plan→code→review as disk stages." },
      { label: "In-chat only (no multi-model)", description: "Skip orchestra dispatch." },
      { label: "Re-suggest split from ListModels", description: "Ignore the lock and re-pick." },
    ],
    generic: [
      { label: "Proceed with the current task (Recommended)", description: goalLine },
      { label: "ICM resumable workspace", description: "Stamp ./.icm and run plan→code→review as disk stages." },
      { label: "In-chat only (no multi-model)", description: "Skip orchestra dispatch; current model does the work." },
      { label: "Re-suggest split from ListModels", description: "Ignore the lock and re-pick planner/coder/reviewer." },
    ],
  };
  const lead =
    surface === "qa"
      ? "Which model reviews / QA (lead)?"
      : "Which model reviews / QA?";
  return {
    surface,
    goal: goalLine,
    questions: [
      {
        question:
          surface === "swarm"
            ? "Set the goal for this swarm run?"
            : surface === "qa"
              ? "Set the QA goal?"
              : "Set the goal and run mode?",
        header: "Goal",
        multiSelect: false,
        options: goalOptions[surface] || goalOptions.generic,
      },
      {
        question: "Which model plans?",
        header: "Planner",
        multiSelect: false,
        options: opt("planner", "account:zai-individual-coding-plan/GLM-5.4$max"),
      },
      {
        question: surface === "qa" ? "Which model executes / walks the app?" : "Which model writes code / executes?",
        header: "Coder",
        multiSelect: false,
        options: opt("coder", "openrouter/anthropic/claude-sonnet-5.5"),
      },
      {
        question: lead,
        header: "Reviewer",
        multiSelect: false,
        options: opt("reviewer", "83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-terra"),
      },
    ],
  };
}

async function handleRequest(req) {
  const { id, method, params } = req;
  switch (method) {
    case "initialize":
      sendResult(id, {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "llm-orchestra", version: VERSION },
      });
      return;
    case "notifications/initialized":
      return;
    case "ping":
      sendResult(id, {});
      return;
    case "tools/list":
      sendResult(id, { tools: TOOLS });
      return;
    case "tools/call": {
      const name = params?.name;
      const args = params?.arguments || {};
      try {
        switch (name) {
          case "orchestra_config":
            sendResult(id, handleConfig(args));
            return;
          case "orchestra_suggest": {
            const text = String(args.models_text || "");
            if (!text.trim()) {
              sendResult(id, errResult("models_text is required (paste the ListModels output)", "ORCHESTRA_EMPTY_MODELS"));
              return;
            }
            const s = suggestBindings(text);
            appendLog({ tool: "orchestra_suggest", ok: s.ok, considered: s.considered });
            sendResult(id, toolText(s));
            return;
          }
          case "orchestra_pipeline": {
            const task = String(args.task || "").trim();
            if (!task) {
              sendResult(id, errResult("task is required", "ORCHESTRA_EMPTY_TASK"));
              return;
            }
            const cfg = loadConfig();
            if (!isConfigured(cfg)) {
              sendResult(
                id,
                errResult(
                  "Roles are not configured. Call ListModels → orchestra_suggest → orchestra_config set, then retry.",
                  "ORCHESTRA_UNCONFIGURED",
                ),
              );
              return;
            }
            const mode = ["full", "plan", "code", "review"].includes(args.mode) ? args.mode : "full";
            const p = buildPipeline(cfg, {
              task,
              context: args.context,
              plan: args.plan,
              diff: args.diff,
              mode,
            });
            appendLog({ tool: "orchestra_pipeline", mode, task_chars: task.length });
            sendResult(id, toolText(p));
            return;
          }
          case "orchestra_ask":
            sendResult(id, await handleAsk(args));
            return;
          case "orchestra_log":
            sendResult(id, toolText({ events: readLog(Number(args.limit) || 20) }));
            return;
          case "orchestra_icm_init":
            try {
              sendResult(id, toolText(icmInit(loadConfig(), args)));
            } catch (e) {
              sendResult(id, errResult(e.message, "ORCHESTRA_ICM_FAIL"));
            }
            return;
          case "orchestra_icm_status":
            sendResult(id, toolText(icmStatus(args.root)));
            return;
          case "orchestra_form":
            sendResult(id, toolText(buildForm(args)));
            return;
          case "orchestra_providers": {
            const cfg = loadConfig();
            const names = Object.keys(cfg.providers || {});
            if (args.ping) {
              if (!names.includes(args.ping)) {
                sendResult(id, errResult(`Unknown provider "${args.ping}"`, "ORCHESTRA_BAD_PROVIDER"));
                return;
              }
              sendResult(id, toolText({ ping: args.ping, ...(await pingProvider(cfg, args.ping)) }));
              return;
            }
            sendResult(
              id,
              toolText({
                providers: names.map((n) => ({
                  name: n,
                  type: cfg.providers[n].type || "openai",
                  baseURL: cfg.providers[n].baseURL,
                  hasApiKey: Boolean(cfg.providers[n].apiKey || (cfg.providers[n].apiKeyEnv && process.env[cfg.providers[n].apiKeyEnv])),
                })),
                note: "Session dispatch (default) does not need providers. Add them in ~/.llm-orchestra/config.json.",
              }),
            );
            return;
          }
          default:
            sendResult(id, errResult(`Unknown tool: ${name}`, "ORCHESTRA_UNKNOWN_TOOL"));
        }
      } catch (e) {
        sendResult(id, errResult(e.message, "ORCHESTRA_TOOL_FAIL"));
      }
      return;
    }
    default:
      sendError(id, -32601, `Method not found: ${method}`);
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    sendError(null, -32700, "Parse error");
    return;
  }
  Promise.resolve(handleRequest(req)).catch((e) => {
    sendError(req?.id, -32603, e?.message || "internal error");
  });
});
rl.on("close", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

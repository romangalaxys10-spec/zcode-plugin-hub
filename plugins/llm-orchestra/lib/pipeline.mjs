/**
 * Pipeline prompt templates, phase builder, and first-run model suggestions
 * parsed from ListModels output.
 */

export const ROLE_ORDER = ["planner", "coder", "reviewer"];

const STOP_MODELS =
  /\b(whisper|tts|kokoro|parakeet|embedding|asr|image-edit|image_gen|dall-e|stable-diffusion|sora|veo|video)\b/i;

export function parseListModels(text) {
  const lines = String(text || "").split(/\r?\n/);
  const models = [];
  for (const line of lines) {
    const m = line.match(
      /^\s*(\S[^\n]*?)\s+—\s+(.+?);\s*levels:\s*([^\n]+?)\s*(?:\(default ([^\s)]+)\))?\s*(\[current\])?\s*$/,
    );
    if (!m) continue;
    const id = m[1].trim();
    const provider = m[2].trim();
    const levelsRaw = m[3] || "";
    const defLevel = (m[4] || "").trim();
    const current = Boolean(m[5]);
    const levels = levelsRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const usableLevels = levels.filter((l) => l && l !== "disabled");
    if (!usableLevels.length) continue;
    if (defLevel === "disabled") continue;
    if (STOP_MODELS.test(id) || STOP_MODELS.test(provider)) continue;
    models.push({ id, provider, levels: usableLevels, defaultLevel: defLevel || usableLevels[usableLevels.length - 1], current });
  }
  return models;
}

export function familyOf(id) {
  const s = String(id || "").toLowerCase();
  if (/claude|anthropic/.test(s)) return "anthropic";
  if (/gpt|openai|codex|o[123]-/.test(s)) return "openai";
  if (/glm|z-ai|zai|chat\.z\.ai/.test(s)) return "zai";
  if (/gemini|google/.test(s)) return "google";
  if (/deepseek/.test(s)) return "deepseek";
  if (/qwen/.test(s)) return "qwen";
  if (/grok|x-ai/.test(s)) return "xai";
  if (/minimax/.test(s)) return "minimax";
  if (/kimi|moonshot/.test(s)) return "moonshot";
  if (/mimo/.test(s)) return "xiaomi";
  if (/step/.test(s)) return "stepfun";
  return "other";
}

const PLANNER_HINTS = [
  /glm-5\.4/i,
  /gpt-5\.6-terra/i,
  /claude-opus/i,
  /gemini-4-hydrogen-high/i,
  /gemini-3\.8-flash-high/i,
  /deepseek-v4/i,
  /o3/i,
];
const CODER_HINTS = [
  /claude-sonnet/i,
  /glm-5\.4/i,
  /glm-5\.3-flashx/i,
  /gpt-5\.6/i,
  /deepseek/i,
  /mimo/i,
  /codex/i,
  /north-mini-code/i,
];
const REVIEWER_HINTS = [/gpt-5/i, /claude-opus/i, /gemini/i, /grok/i, /claude-fable/i];

function score(models, id, hints, preferredFamily) {
  const fam = familyOf(id);
  let s = 0;
  hints.forEach((re, i) => {
    if (re.test(id)) s += hints.length - i; // earlier hints weigh more
  });
  if (preferredFamily && fam === preferredFamily) s += 3;
  if (/flash|xhigh|high/.test(id) && hints === PLANNER_HINTS) s -= 1; // speed tiers plan worse
  return s;
}

/**
 * Pick one model per core role from ListModels text.
 * Reviewer prefers a different family than coder so review is a real cross-check.
 */
export function suggestBindings(listModelsText) {
  const models = parseListModels(listModelsText);
  if (!models.length) {
    return { ok: false, reason: "NO_USABLE_CHAT_MODELS", suggestion: {} };
  }
  const pick = (hints, { notFamily, notId } = {}) => {
    let best = null;
    let bestScore = -1;
    for (const m of models) {
      if (notId && m.id === notId) continue;
      if (notFamily && familyOf(m.id) === notFamily) continue;
      const s = score(models, m.id, hints, null);
      if (s > bestScore) {
        best = m;
        bestScore = s;
      }
    }
    if (!best) {
      best =
        models.find((m) => (!notId || m.id !== notId) && (!notFamily || familyOf(m.id) !== notFamily)) ||
        models.find((m) => !notId || m.id !== notId) ||
        models[0];
    }
    return best;
  };

  const planner = pick(PLANNER_HINTS);
  const coder = pick(CODER_HINTS, { notId: planner.id });
  // Reviewer: different family than coder when possible, and not the same model.
  let reviewer = pick(REVIEWER_HINTS, { notFamily: familyOf(coder.id), notId: coder.id });
  if (familyOf(reviewer.id) === familyOf(coder.id) || reviewer.id === coder.id) {
    const alt = models.find((m) => familyOf(m.id) !== familyOf(coder.id) && m.id !== coder.id);
    if (alt) reviewer = alt;
  }

  const withLevel = (m) => {
    const lvl = m.defaultLevel;
    const strong = /max|high|xhigh/.test(lvl) ? lvl : null;
    return strong && !m.id.includes("$") ? `${m.id}$${strong}` : m.id;
  };

  return {
    ok: true,
    suggestion: {
      planner: withLevel(planner),
      coder: coder.id,
      reviewer: reviewer.id,
    },
    picked: { planner: planner.id, coder: coder.id, reviewer: reviewer.id },
    families: {
      planner: familyOf(planner.id),
      coder: familyOf(coder.id),
      reviewer: familyOf(reviewer.id),
    },
    considered: models.length,
  };
}

export function planPrompt(task, context) {
  return [
    "You are the PLANNER in a multi-model pipeline. Produce an implementation plan. Do not write the full implementation.",
    "",
    "Output exactly these sections:",
    "## Goal",
    "Two sentences.",
    "## Files",
    "Each file: path, create-or-change, why. No file dumps.",
    "## Steps",
    "Numbered. Each step is verifiable (command, file, or observable result).",
    "## Edge cases",
    "Inputs, failures, concurrency, security. One line each.",
    "## Acceptance criteria",
    "Checkable statements. The coder and reviewer will use these.",
    "## Open questions",
    "Or 'none'.",
    "",
    "Task:",
    task,
    "",
    context ? `Repository / task context:\n${context}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function codePrompt(task, plan, context) {
  return [
    "You are the CODER in a multi-model pipeline. Implement the plan.",
    "Smallest complete change that satisfies the acceptance criteria. No scope creep.",
    "Preserve unrelated behavior. Handle errors explicitly. No placeholders in production paths.",
    "After editing, run available checks (compile / tests / lint) and report the ACTUAL command and output.",
    "End with a line 'FILES CHANGED:' then one path per line.",
    "",
    "Task:",
    task,
    "",
    "Plan to implement:",
    plan || "(no separate plan; implement from the task)",
    "",
    context ? `Context:\n${context}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function reviewPrompt(task, diff, plan, acceptance) {
  return [
    "You are the REVIEWER/QA in a multi-model pipeline. Attack the change. Do not rewrite it.",
    "",
    "For each finding: severity (BLOCKER | MAJOR | MINOR | NIT), file:line, why it matters, suggested fix.",
    "Check: correctness, edge cases, security, missing tests, contract mismatch, incomplete work.",
    plan ? `Plan / acceptance criteria:\n${plan || acceptance || ""}` : "",
    "",
    "End with exactly one line:",
    "VERDICT: PASS",
    "or",
    "VERDICT: FAIL",
    "",
    "Task:",
    task,
    "",
    "Diff / changed files:",
    diff || "(no diff supplied; review from the task description and any files you can read)",
  ]
    .filter(Boolean)
    .join("\n");
}

export function fixPrompt(reviewText, extra) {
  return [
    "You are the CODER again. The reviewer rejected the last change.",
    "Fix every BLOCKER and MAJOR. Do not expand scope. Do not rewrite unrelated code.",
    "After editing, re-run checks and report actual output.",
    "",
    "Review findings:",
    reviewText,
    extra ? `\n${extra}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Build the phase list the host agent executes.
 * mode: full | plan | code | review
 */
export function buildPipeline(cfg, { task, context, plan, diff, mode = "full" }) {
  const phases = [];
  const roles = cfg.roles || {};

  const envelope = (phase, role, prompt) => {
    // Per-role kind wins over global dispatch. Coder almost always needs a session (tools).
    let kind = cfg.dispatch || "session";
    let model = roles[role] || "(unconfigured)";
    if (role === "coder" && kind === "api" && typeof roles.coder === "string") {
      // A string coder id is a ZCode session model even in api mode.
      kind = "session";
    }
    if (typeof roles[role] === "object" && roles[role]?.provider) kind = "api";
    if (typeof roles[role] === "string" && roles[role] && roles[role] !== "auto" && roles[role] !== "current") {
      kind = "session";
    }
    return {
      phase,
      role,
      dispatch: kind,
      model: typeof model === "object" ? model.model : model,
      how:
        kind === "api"
          ? "Call orchestra_ask with this role and prompt; the reply is in `text`."
          : "CreateSession(model, prompt) → WaitSessions → ReadSession. Use the assistant text. Do not invent it.",
      prompt,
    };
  };

  if (mode === "full" || mode === "plan") {
    phases.push(envelope("plan", "planner", planPrompt(task, context)));
  }
  if (mode === "full" || mode === "code") {
    phases.push({ ...envelope("code", "coder", codePrompt(task, plan, context)), uses_plan: Boolean(plan) });
  }
  if (mode === "full" || mode === "review") {
    phases.push(envelope("review", "reviewer", reviewPrompt(task, diff, plan)));
  }
  return {
    mode,
    review_loops: cfg.pipeline?.review_loops ?? 1,
    require_review_pass: cfg.pipeline?.require_review_pass ?? true,
    phases,
    next: "Execute phases in order. After code, collect `git diff` (or FILES CHANGED) and feed it to review. If VERDICT: FAIL, send fixPrompt to the coder session, then review again, up to review_loops.",
  };
}

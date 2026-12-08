/**
 * ICM workspace for the orchestra pipeline.
 * Form: Pipeline (Interpretable Context Methodology).
 * Upstream skill is vendored at skills/icm-architect/ (RinDig/icm-architect, MIT).
 * A run workspace is a small Pipeline stamp: AGENTS.md, CONTEXT.md, three stages.
 * The full method stays in the plugin (one home per fact); the workspace links to it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VENDORED = path.join(PLUGIN_ROOT, "skills", "icm-architect");

export function icmSkillRoot() {
  if (!fs.existsSync(path.join(VENDORED, "SKILL.md"))) {
    throw new Error(`Vendored ICM skill missing SKILL.md at ${VENDORED}`);
  }
  return VENDORED;
}

function realpathSafe(p) {
  // Realpath existing paths. For a not-yet-created workspace, realpath the
  // nearest existing ancestor and rejoin the missing tail, so we do not
  // collapse the target onto that ancestor.
  const abs = path.resolve(p);
  try {
    return fs.realpathSync(abs);
  } catch {
    let cur = abs;
    const tail = [];
    for (;;) {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      tail.unshift(path.basename(cur));
      cur = parent;
      try {
        return path.join(fs.realpathSync(cur), ...tail);
      } catch {
        /* keep walking */
      }
    }
  }
}

function assertSafeWorkspace(root) {
  const workspace = realpathSafe(path.resolve(root));
  const home = realpathSafe(path.resolve(os.homedir()));
  // Block these trees entirely (the root and everything inside).
  const systemTrees = [
    "/tmp",
    "/private/tmp",
    "/etc",
    "/usr",
    "/var",
    "/bin",
    "/sbin",
    "/System",
    "/Library",
  ].map((p) => realpathSafe(p));
  // Block only the exact folder, not nested projects under it.
  const identityForbidden = [
    path.parse(workspace).root,
    home,
    path.join(home, "Documents"),
    path.join(home, "Desktop"),
    path.join(home, "Downloads"),
    PLUGIN_ROOT,
    path.dirname(PLUGIN_ROOT),
  ].map((p) => realpathSafe(p));
  if (identityForbidden.some((p) => workspace === p)) {
    throw new Error(`Refusing to use ${workspace} as an ICM workspace`);
  }
  for (const fp of systemTrees) {
    if (workspace === fp) {
      throw new Error(`Refusing to use ${workspace} as an ICM workspace`);
    }
    const rel = path.relative(fp, workspace);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      throw new Error(`Refusing to use ${workspace} as an ICM workspace (inside forbidden root ${fp})`);
    }
  }
  // Must be at least two levels below the volume root.
  const rel = path.relative(path.parse(workspace).root, workspace);
  if (!rel || rel.split(path.sep).filter(Boolean).length < 2) {
    throw new Error(`ICM workspace must be a nested folder, not ${workspace}`);
  }
  return workspace;
}

function copyDirNoSymlinks(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === ".DS_Store") continue;
    if (entry.isSymbolicLink()) continue; // never follow
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirNoSymlinks(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

export function icmPipelineInfo(cfg) {
  return {
    enabled: Boolean(cfg?.pipeline?.icm),
    skill: "skills/icm-architect/SKILL.md",
    vendor: "RinDig/icm-architect (MIT, Van Clief & McDermott)",
  };
}

/**
 * Stamp a Pipeline ICM under root. Does not overwrite an existing workspace
 * unless force is true AND the target already looks like an orchestra ICM.
 */
export function icmInit(cfg, { task, root, force = false } = {}) {
  const skill = icmSkillRoot();
  const t = String(task || "").trim();
  if (!t) throw new Error("task is required");
  const workspace = assertSafeWorkspace(String(root || process.env.ORCHESTRA_ICM_DIR || path.join(process.cwd(), ".icm")));

  const marker = path.join(workspace, "AGENTS.md");
  if (fs.existsSync(marker) && !force) {
    return {
      created: false,
      workspace,
      reason: "ALREADY_EXISTS",
      next: "Read AGENTS.md and resume the stage that has no output yet.",
    };
  }
  if (force) {
    // Only rm a folder that is already an ICM (or empty). Never a foreign tree.
    const looksLikeIcm =
      fs.existsSync(marker) ||
      (fs.existsSync(workspace) && fs.readdirSync(workspace).filter((n) => n !== ".DS_Store").length === 0);
    if (fs.existsSync(workspace) && !looksLikeIcm) {
      throw new Error(`Refusing force: ${workspace} is not an ICM workspace (no AGENTS.md, not empty)`);
    }
    fs.rmSync(workspace, { recursive: true, force: true });
  }

  const created = new Date().toISOString();

  fs.mkdirSync(workspace, { recursive: true });
  for (const p of [
    "stages/01_plan/output",
    "stages/02_code/output",
    "stages/03_review/output",
    "_shared",
    "_tools",
  ]) {
    fs.mkdirSync(path.join(workspace, p), { recursive: true });
  }

  // Factory: bindings only. The method lives in the plugin; copy scripts, not the whole skill.
  const toolsSrc = path.join(skill, "scripts");
  if (fs.existsSync(toolsSrc)) copyDirNoSymlinks(toolsSrc, path.join(workspace, "_tools"));

  fs.writeFileSync(
    path.join(workspace, "_shared", "bindings.md"),
    JSON.stringify(
      {
        task: t,
        roles: cfg.roles,
        pipeline: cfg.pipeline,
        created,
        form: "pipeline",
        stages: ["01_plan", "02_code", "03_review"],
        method: "ICM Pipeline; full skill in the llm-orchestra plugin at skills/icm-architect/SKILL.md",
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  fs.writeFileSync(
    path.join(workspace, "AGENTS.md"),
    [
      "---",
      "name: icm-orchestra-run",
      "description: Orchestra run as an ICM Pipeline. Read this first; do not load the whole workspace.",
      "---",
      "",
      `# Orchestra ICM: ${t.slice(0, 80)}`,
      "",
      "You are running an LLM Orchestra plan → code → review pipeline as an ICM workspace.",
      "Load only this file, the current stage CONTEXT.md, and that stage's inputs.",
      "",
      "## Routing",
      "",
      "| If you are | Go to | Read first |",
      "|---|---|---|",
      "| Starting, or plan.md missing | `stages/01_plan/` | this file + `stages/01_plan/CONTEXT.md` |",
      "| Implementing | `stages/02_code/` | `stages/01_plan/output/plan.md` + `stages/02_code/CONTEXT.md` |",
      "| Reviewing / QA | `stages/03_review/` | `stages/02_code/output/` + `stages/03_review/CONTEXT.md` |",
      "| Bindings, loops, models | `_shared/bindings.md` | do not put content here |",
      "| Method question | plugin skill `icm-architect` | do not load the whole vendored tree |",
      "",
      "## Status from disk",
      "",
      "- Plan: `stages/01_plan/output/plan.md` + `check.md`",
      "- Code: `stages/02_code/output/FILES_CHANGED.txt` / `changes.patch` / `report.md` + `check.md`",
      "- Review: `stages/03_review/output/review.md` + `check.md`",
      "- `check.md` first line `pass` or `fail: why`. A fail stops that stage's consumer.",
      "",
      "## Invariants (short)",
      "",
      "One folder one job. Numbering is order. Every stage ends at a check.",
      "Load only what the step needs. Status is files on disk. Do not invent a phase reply.",
      "",
      `Task: ${t}`,
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(workspace, "CONTEXT.md"),
    [
      `# Orchestra pipeline - ${t.slice(0, 60)}`,
      "",
      "Form: Pipeline. Sequence: 01_plan → 02_code → 03_review. Review FAIL loops to 02 up to `review_loops`.",
      "",
      "```json",
      JSON.stringify(
        {
          review_loops: cfg.pipeline?.review_loops ?? 1,
          require_review_pass: cfg.pipeline?.require_review_pass ?? true,
          icm: true,
        },
        null,
        2,
      ),
      "```",
      "",
      "Do not put plan text in this file. It lives in `stages/01_plan/output/plan.md`.",
      "",
    ].join("\n"),
    "utf8",
  );

  const stage = (nn, name, job, inputs, process, outputs, check) => {
    fs.writeFileSync(
      path.join(workspace, "stages", `${nn}_${name}`, "CONTEXT.md"),
      [
        `# ${nn}_${name} - ${job}`,
        "",
        `One job: ${job}.`,
        "",
        "## Inputs",
        inputs,
        "",
        "Do NOT load: other stages' references, the whole plugin skill tree, prior runs.",
        "",
        "## Process",
        process,
        "",
        "## Outputs",
        outputs,
        "",
        "## Check",
        check,
        "",
      ].join("\n"),
      "utf8",
    );
  };

  stage(
    "01",
    "plan",
    "produce the implementation plan",
    [
      "- Working (this run): the task in `_shared/bindings.md`",
      "- Reference (every run): `_shared/bindings.md` (roles.pipeline)",
      "- Optional context the caller passed, in the plan prompt",
    ].join("\n"),
    [
      "1. Call the planner model (session or API) with the plan prompt from `orchestra_pipeline`.",
      "2. Write the assistant text to `output/plan.md`. Never invent it.",
      "3. If the planner failed, write `output/check.md` with `fail: <why>` and stop.",
    ].join("\n"),
    "- `output/plan.md`",
    [
      "A person (or the conductor) confirms `output/plan.md` is non-empty and has Goal / Files / Steps / Acceptance criteria.",
      "Then write `output/check.md` first line `pass`. A missing plan is `fail`.",
    ].join("\n"),
  );

  stage(
    "02",
    "code",
    "implement the plan in the target repo",
    [
      "- Working (this run): `../01_plan/output/plan.md`",
      "- Reference: `_shared/bindings.md` (coder model)",
      "- The target repo is OUTSIDE this ICM (the ZCode project). This folder records the run; it does not hold the product code unless the task is self-contained.",
    ].join("\n"),
    [
      "1. If `../01_plan/output/check.md` is missing or first line is not `pass`, stop.",
      "2. Call the coder model session with the code prompt + plan.",
      "3. Collect `git diff` (or FILES CHANGED) from the target repo.",
      "4. Write the diff/summary to `output/changes.patch` and the model's report to `output/report.md`.",
      "5. List changed paths one per line in `output/FILES_CHANGED.txt`.",
    ].join("\n"),
    ["- `output/changes.patch`", "- `output/report.md`", "- `output/FILES_CHANGED.txt`"].join("\n"),
    [
      "Conductor confirms FILES_CHANGED.txt is non-empty OR report.md says no-op with a reason.",
      "Write `output/check.md` `pass` or `fail: <why>`.",
    ].join("\n"),
  );

  stage(
    "03",
    "review",
    "QA the change and issue a verdict",
    [
      "- Working (this run): `../02_code/output/changes.patch` and `FILES_CHANGED.txt`",
      "- Reference: `../01_plan/output/plan.md` (acceptance criteria)",
      "- Reference: `_shared/bindings.md` (reviewer model)",
    ].join("\n"),
    [
      "1. If `../02_code/output/check.md` is not `pass`, stop.",
      "2. Call the reviewer model with the review prompt + diff.",
      "3. Write the full review to `output/review.md`.",
      "4. Find `VERDICT: PASS` or `VERDICT: FAIL`. Copy that verdict to `output/check.md` as `pass` or `fail: see review.md`.",
      "5. On FAIL and loops remain: re-run 02 with fixPrompt, then this stage again.",
    ].join("\n"),
    ["- `output/review.md`", "- `output/check.md`"].join("\n"),
    [
      "The reviewer's VERDICT line is the gate. Do not upgrade FAIL to PASS.",
      "require_review_pass=true means the run is not done until check.md is `pass`.",
    ].join("\n"),
  );

  return {
    created: true,
    workspace,
    form: "pipeline",
    stages: ["01_plan", "02_code", "03_review"],
    vendored_skill: "skills/icm-architect/SKILL.md",
    next: "Run 01_plan. Write output/plan.md from the real planner reply. Then 02, then 03.",
  };
}

export function icmStatus(root) {
  const workspace = path.resolve(String(root || path.join(process.cwd(), ".icm")));
  const has = (p) => fs.existsSync(path.join(workspace, p));
  const readFirst = (p) => {
    try {
      return String(fs.readFileSync(path.join(workspace, p), "utf8")).split("\n")[0].trim();
    } catch {
      return "";
    }
  };
  return {
    workspace,
    exists: has("AGENTS.md"),
    plan: has("stages/01_plan/output/plan.md"),
    plan_check: readFirst("stages/01_plan/output/check.md"),
    code: has("stages/02_code/output/FILES_CHANGED.txt") || has("stages/02_code/output/changes.patch"),
    code_check: readFirst("stages/02_code/output/check.md"),
    review: has("stages/03_review/output/review.md"),
    review_check: readFirst("stages/03_review/output/check.md"),
  };
}

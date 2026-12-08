#!/usr/bin/env node
// Lock the suggested planner/coder/reviewer split into ~/.llm-orchestra/config.json
import { saveConfig, loadConfig, configPath } from "../lib/config.mjs";
import { suggestBindings } from "../lib/pipeline.mjs";
import { readFileSync } from "node:fs";

// Condensed ListModels dump (enabled chat models on this host, 8 Dec 2026).
const text = readFileSync(new URL("./listmodels.txt", import.meta.url), "utf8");
const s = suggestBindings(text);
if (!s.ok) {
  console.error("suggest failed", s);
  process.exit(1);
}
const cfg = saveConfig({ roles: s.suggestion, dispatch: "session" });
console.log("wrote", configPath());
console.log(JSON.stringify(cfg.roles, null, 2));
console.log("families", JSON.stringify(s.families));

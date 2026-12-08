import test from "node:test";
import assert from "node:assert/strict";

import { resolveRole } from "../lib/config.mjs";
import { parseListModels, suggestBindings } from "../lib/pipeline.mjs";

test("parseListModels parses an em-dash ListModels line", () => {
  const text = [
    "account:zai-individual-coding-plan/GLM-5.4 — Z.AI coding plan; levels: low, high, max (default max) [current]",
    "openrouter/anthropic/claude-sonnet-4-6 — OpenRouter; levels: low, high (default high)",
  ].join("\n");
  const models = parseListModels(text);
  assert.equal(models.length, 2);
  assert.equal(models[0].id, "account:zai-individual-coding-plan/GLM-5.4");
  assert.equal(models[0].provider, "Z.AI coding plan");
  assert.deepEqual(models[0].levels, ["low", "high", "max"]);
  assert.equal(models[0].defaultLevel, "max");
  assert.equal(models[0].current, true);
  assert.equal(models[1].id, "openrouter/anthropic/claude-sonnet-4-6");
  assert.equal(models[1].current, false);
  assert.equal(models[1].defaultLevel, "high");
});

test("parseListModels skips a disabled-only row", () => {
  const text = "foo/bar — Some provider; levels: disabled (default disabled)";
  assert.deepEqual(parseListModels(text), []);
});

test("parseListModels skips a whisper / audio row", () => {
  const text = "openai/whisper-large — OpenAI; levels: tiny, base (default base)";
  assert.deepEqual(parseListModels(text), []);
});

test("parseListModels falls back to the last usable level when no default is given", () => {
  const text = "prov/model-1 — Prov; levels: low, high";
  const models = parseListModels(text);
  assert.equal(models.length, 1);
  assert.equal(models[0].defaultLevel, "high");
  assert.equal(models[0].current, false);
});

test("resolveRole: empty / auto / current resolve to the current session model", () => {
  const cfg = { roles: { planner: "", coder: "current", reviewer: "auto" } };
  assert.equal(resolveRole(cfg, "planner").kind, "current");
  assert.equal(resolveRole(cfg, "coder").kind, "current");
  assert.equal(resolveRole(cfg, "reviewer").kind, "current");
});

test("resolveRole: session string binding", () => {
  const cfg = { roles: { coder: "openrouter/anthropic/claude-sonnet-4-6" } };
  const r = resolveRole(cfg, "coder");
  assert.equal(r.kind, "session");
  assert.equal(r.role, "coder");
  assert.equal(r.model, "openrouter/anthropic/claude-sonnet-4-6");
});

test("resolveRole: api object binding", () => {
  const cfg = {
    roles: { reviewer: { provider: "zai", model: "glm-5.4", instructions: "be strict" } },
  };
  const r = resolveRole(cfg, "reviewer");
  assert.equal(r.kind, "api");
  assert.equal(r.provider, "zai");
  assert.equal(r.model, "glm-5.4");
  assert.equal(r.instructions, "be strict");
});

test("resolveRole: api object missing provider falls back to current with an error", () => {
  const cfg = { roles: { coder: { model: "glm-5.4" } } };
  const r = resolveRole(cfg, "coder");
  assert.equal(r.kind, "current");
  assert.equal(r.error, "ROLE_OBJECT_NEEDS_PROVIDER_AND_MODEL");
});

test("resolveRole: qa falls back to a bound reviewer", () => {
  const cfg = { roles: { qa: "", reviewer: "openai/gpt-5.6" } };
  const r = resolveRole(cfg, "qa");
  assert.equal(r.kind, "session");
  assert.equal(r.role, "reviewer");
  assert.equal(r.model, "openai/gpt-5.6");
});

test("resolveRole: qa with no reviewer stays current", () => {
  const cfg = { roles: { qa: "" } };
  assert.equal(resolveRole(cfg, "qa").kind, "current");
});

test("suggestBindings picks a reviewer from a different family than coder when possible", () => {
  const text = [
    "anthropic/claude-sonnet-4-6 — Anthropic; levels: low, high (default high)",
    "openai/gpt-5.6 — OpenAI; levels: low, high (default high)",
    "zai-org/glm-5.4 — Z.AI; levels: low, high, max (default max) [current]",
  ].join("\n");
  const s = suggestBindings(text);
  assert.equal(s.ok, true);
  assert.notEqual(s.picked.coder, s.picked.planner);
  assert.notEqual(s.picked.coder, s.picked.reviewer);
  assert.notEqual(s.families.coder, s.families.reviewer);
});

test("suggestBindings fails closed when no usable chat models exist", () => {
  const s = suggestBindings("foo/bar — X; levels: disabled (default disabled)");
  assert.equal(s.ok, false);
  assert.equal(s.reason, "NO_USABLE_CHAT_MODELS");
});

test("suggestBindings falls back to the same family when that is the only option", () => {
  const text = [
    "anthropic/claude-opus-4 — Anthropic; levels: low, high (default high)",
    "anthropic/claude-sonnet-4-6 — Anthropic; levels: low, high (default high)",
  ].join("\n");
  const s = suggestBindings(text);
  assert.equal(s.ok, true);
  assert.equal(s.families.coder, "anthropic");
  assert.equal(s.families.reviewer, "anthropic");
});

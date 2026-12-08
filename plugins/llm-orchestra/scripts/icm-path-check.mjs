#!/usr/bin/env node
import { icmInit } from "../lib/icm.mjs";
const ok = icmInit({ roles: {}, pipeline: {} }, { task: "t", root: "/Users/d/Documents/Projects/ZAI Support/.icm-test" });
console.log("project", ok.created, ok.workspace);
for (const root of ["/etc/nginx/icm", "/tmp/icm", "/Users/d"]) {
  try {
    icmInit({ roles: {}, pipeline: {} }, { task: "t", root });
    console.log("ALLOWED (bad)", root);
  } catch (e) {
    console.log("refused", root, e.message.slice(0, 90));
  }
}

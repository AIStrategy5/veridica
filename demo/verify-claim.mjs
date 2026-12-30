#!/usr/bin/env node
// verify-claim.mjs — run the MLR claim verifier through the Claude Agent SDK.
//
// What this does:
//   1. Launches the existing Python verifier (pharma-mlr-claim-verifier-mcp) as an
//      MCP stdio server. That server exposes one tool, verify_claim(claim, drug,
//      label_path), and runs its DETERMINISTIC rules-only layer — no API key, no
//      model — so the verdict is reproducible.
//   2. Uses the Claude Agent SDK to drive an agent that receives a drug claim,
//      calls verify_claim, and reports the verdict, routing action, and evidence.
//
// This is the "verification layer between an autonomous agent and a regulated
// system": the agent cannot hand-wave a verdict — it must go through the tool.
//
// Usage:
//   node demo/verify-claim.mjs "Rezdiffra is proven effective in F4 cirrhosis."
//   node demo/verify-claim.mjs            # runs a built-in example claim
//
// Env overrides (all optional):
//   VERIFIER_ROOT  path to the pharma-mlr-claim-verifier-mcp checkout
//   LABEL_PATH     path to the FDA label PDF
//   DRUG           drug key (default: rezdiffra)
//
// Auth: the AGENT uses your existing Claude Code / ANTHROPIC_API_KEY auth. The
// verifier TOOL underneath needs neither.

import { query } from "@anthropic-ai/claude-agent-sdk";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// --- resolve the sibling verifier project -------------------------------------
const VERIFIER_ROOT =
  process.env.VERIFIER_ROOT ||
  resolve(__dirname, "..", "..", "pharma-mlr-claim-verifier-mcp");
const PYTHON = resolve(VERIFIER_ROOT, ".venv", "bin", "python");
const LABEL_PATH =
  process.env.LABEL_PATH ||
  resolve(VERIFIER_ROOT, "data", "sources", "rezdiffra_label.pdf");
const DRUG = process.env.DRUG || "rezdiffra";

// The one tool this script is allowed to run (mcp__<server>__<tool>).
const VERIFY_TOOL = "mcp__mlr-verifier__verify_claim";

// --- claim comes from argv, or fall back to a known off-label example ---------
const claim =
  process.argv.slice(2).join(" ").trim() ||
  "Rezdiffra is proven effective in patients with F4 cirrhosis.";

// --- preflight: fail loudly with guidance, not a stack trace -------------------
function die(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}
if (!existsSync(VERIFIER_ROOT))
  die(
    `Verifier project not found at:\n    ${VERIFIER_ROOT}\n` +
      `Set VERIFIER_ROOT to its path.`,
  );
if (!existsSync(PYTHON))
  die(
    `No virtualenv python at:\n    ${PYTHON}\n` +
      `In the verifier project run:  python3 -m venv .venv && ` +
      `.venv/bin/pip install -r requirements.txt`,
  );
if (!existsSync(LABEL_PATH))
  die(
    `FDA label PDF not found at:\n    ${LABEL_PATH}\n` +
      `It is git-ignored — download the public Rezdiffra label into ` +
      `data/sources/ or set LABEL_PATH.`,
  );

// The verifier runs its grounded LLM judge only when it has its OWN API key in
// its subprocess env (and MLR_RULES_ONLY isn't set). The agent's auth (Claude
// Code login) does not reach the Python tool — so forward the key explicitly.
const groundedKey = process.env.ANTHROPIC_API_KEY;
const rulesOnlyEnv = process.env.MLR_RULES_ONLY;
const grounded = Boolean(groundedKey) && !rulesOnlyEnv;

// Env handed to the verifier subprocess (only what it needs).
const verifierEnv = { PYTHONPATH: VERIFIER_ROOT };
if (groundedKey) verifierEnv.ANTHROPIC_API_KEY = groundedKey;
if (process.env.MLR_MODEL) verifierEnv.MLR_MODEL = process.env.MLR_MODEL;
if (rulesOnlyEnv) verifierEnv.MLR_RULES_ONLY = rulesOnlyEnv;

console.log("MLR claim verifier · via Claude Agent SDK");
console.log("─".repeat(60));
console.log(`Claim : ${claim}`);
console.log(`Drug  : ${DRUG}`);
console.log(`Label : ${LABEL_PATH}`);
console.log(
  `Mode  : ${
    grounded
      ? "grounded LLM judge (temperature 0) + rules"
      : "rules-only — set ANTHROPIC_API_KEY for the grounded judge"
  }`,
);
console.log("─".repeat(60), "\n");

// --- the agent prompt ----------------------------------------------------------
const prompt =
  `You are an MLR verification assistant. Verify this promotional claim by ` +
  `calling the verify_claim tool exactly once — do not judge the claim ` +
  `yourself.\n\n` +
  `claim: ${JSON.stringify(claim)}\n` +
  `drug: ${JSON.stringify(DRUG)}\n` +
  `label_path: ${JSON.stringify(LABEL_PATH)}\n\n` +
  `After the tool returns, report in plain text: the VERDICT and routing ` +
  `ACTION, the confidence, and — for each flag or evidence item — the PI ` +
  `section, page, and the verbatim quote the tool gave. Add one sentence on ` +
  `what a reviewer should do next. Do not invent any fact the tool did not ` +
  `return.`;

const response = query({
  prompt,
  options: {
    // Don't pull in the user's global Claude settings / other MCP servers.
    settingSources: [],
    maxTurns: 4,
    // The Python verifier, spoken to over stdio. No cwd field exists on the
    // stdio config, so PYTHONPATH makes `-m mlr_verifier.server` resolve.
    mcpServers: {
      "mlr-verifier": {
        type: "stdio",
        command: PYTHON,
        args: ["-m", "mlr_verifier.server"],
        env: verifierEnv,
        // Load the verify tool straight into the prompt instead of making the
        // agent discover it via ToolSearch — fewer turns, lower cost.
        alwaysLoad: true,
      },
    },
    // Scope: the verifier tool is the only tool this run may use. A bare
    // allowedTools entry auto-approves it, so the run is non-interactive and
    // nothing else can execute.
    allowedTools: [VERIFY_TOOL],
  },
});

// --- stream the run ------------------------------------------------------------
for await (const message of response) {
  if (message.type === "assistant") {
    for (const block of message.message.content ?? []) {
      if (block.type === "text" && block.text.trim()) {
        console.log(block.text.trim(), "\n");
      } else if (block.type === "tool_use") {
        console.log(`→ calling ${block.name} …\n`);
      }
    }
  } else if (message.type === "user") {
    // tool_result coming back from the verifier — show its raw JSON verdict.
    const content = message.message.content;
    if (Array.isArray(content)) {
      for (const block of content) {
        if (block.type === "tool_result") {
          const text = Array.isArray(block.content)
            ? block.content.map((c) => c.text ?? "").join("")
            : block.content;
          console.log("── verifier output ──");
          console.log(text, "\n");
        }
      }
    }
  } else if (message.type === "result") {
    console.log("─".repeat(60));
    if (message.subtype !== "success") {
      die(`Agent did not complete: ${message.subtype}`);
    }
    const cost = message.total_cost_usd;
    if (typeof cost === "number") {
      console.log(`Done · ${message.num_turns} turns · $${cost.toFixed(4)}`);
    } else {
      console.log(`Done · ${message.num_turns} turns`);
    }
  }
}

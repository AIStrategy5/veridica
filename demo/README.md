# Local demo — claim verifier via the Claude Agent SDK

`verify-claim.mjs` drives the Python **pharma-mlr-claim-verifier-mcp** project
through the [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk).
The agent receives a drug claim, calls the verifier's `verify_claim` tool over
MCP (stdio), and reports the verdict, routing action, and evidence. The agent
cannot judge the claim itself — it must go through the deterministic tool.

## Prerequisites

1. **Node** (this machine: `~/.local/node/current/bin` — put it on PATH):
   ```bash
   export PATH="$HOME/.local/node/current/bin:$PATH"
   ```
2. **The verifier project**, checked out next to this site, with its venv and the
   FDA label PDF in place:
   ```
   ../pharma-mlr-claim-verifier-mcp/
     .venv/                         # python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
     data/sources/rezdiffra_label.pdf   # public FDA label (git-ignored)
   ```
3. **Claude auth** for the agent itself — your existing Claude Code login, or
   `export ANTHROPIC_API_KEY=sk-...`. (The verifier *tool* needs no key: it runs
   rules-only.)

## Run

```bash
npm run verify                                   # built-in off-label example
npm run verify -- "Rezdiffra is indicated for F4 cirrhosis."   # your own claim
```

### Rules-only vs. grounded judge

- **Rules-only** (default, no key): deterministic traps only.
- **Grounded** (full judge): export a key before running — the script forwards it
  to the verifier subprocess, which then runs the LLM judge at temperature 0 and
  returns `SUPPORTED` with verbatim label quotes where the label backs the claim.

  ```bash
  export ANTHROPIC_API_KEY=sk-...
  npm run verify -- "Rezdiffra is indicated for noncirrhotic NASH with moderate fibrosis."
  ```

  `MLR_MODEL` overrides the judge model; `MLR_RULES_ONLY=1` forces rules-only even
  with a key. The `Mode:` line printed at the top tells you which ran.

Override paths with env vars if the layout differs:

```bash
VERIFIER_ROOT=/path/to/pharma-mlr-claim-verifier-mcp \
LABEL_PATH=/path/to/label.pdf \
DRUG=rezdiffra \
npm run verify -- "your claim"
```

## What you'll see

- `OFF_LABEL_RISK → AUTO-FAIL` for claims that reach outside the approved
  population (the deterministic rules catch these with confidence 1.0).
- `NEEDS_LLM → NEEDS_HUMAN_REVIEW` for claims the rules layer can't confirm
  alone — it escalates rather than guessing.

## Scope / honesty notes

- The verifier runs **rules-only** unless `ANTHROPIC_API_KEY` is set in the
  environment, in which case its MCP server builds an Anthropic client and runs
  the **grounded LLM judge** (temperature 0) that returns `SUPPORTED` with
  verbatim label quotes. The agent's own Claude auth does not reach the Python
  tool — the key must be in the environment for the judge to run.
- Public-domain FDA data only. Zero PHI. Not legal or regulatory advice.
- No API key is read from anywhere but the environment; nothing is committed.

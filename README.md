# Kyrona Terminal

Personal Windows x64 desktop shell for Ky. Start `dist/Kyrona Terminal-win32-x64/Kyrona Terminal.exe` (keep the whole directory together). This is a local, unsigned build. It runs with your normal Windows permissions and doesn't replace your default terminal.

- **Git Bash** starts in your home directory. `kyrona` prints the shortcuts. `jana`, `markets` and `projects` change directories. `health` reports local system info. `Tab` completes commands; `Ctrl+R` searches the current Bash session. The private Bash startup file does not load your regular dotfiles or save command history to disk.
- **PowerShell** starts without a profile. **Pi assistant** runs the existing `pi` CLI from Projects only when you choose it. It uses its own configuration, extensions and provider. Don't paste secrets into AI prompts. Kyrona does not forward other tabs to Pi.
- **JANA X402** and **Trading** open ordinary Bash sessions at the local project folders in `core.cjs`. Neither starts a server, signs transactions, or places an order. Tabs are independent but not security sandboxes. Commands run for real.
- **F1** shows shortcuts, **Ctrl+Shift+T** opens a shell, **Ctrl+Tab** changes tabs, **Ctrl+Shift+W** asks to close one. Use `exit` for a graceful shell exit; save edits before closing. Font size and layout reset on launch.
- The footer shows system CPU load, memory use and aggregate local adapter rates, including virtual adapters. Rates may include double counting with VPNs; a dash means unavailable. Stats are local, not performance guarantees.

## Quick actions and Build Your Agent (added 2026-12-20)

- The **Quick actions** bar above the terminal runs common checks with one click: **GPU Status** (read only `nvidia-smi`), **Local Health** (system health plus listeners on `127.0.0.1`), **Git Status**, **Projects**, **Ky Pack** (opens `~/Projects/ky-small-llm`), **Saved Agents**, **Clear**, and **Build Your Agent**. A button types the command into the active Git Bash or PowerShell tab. If no usable shell is open, or the Pi assistant tab is active, it opens a fresh Git Bash tab first.
- **Build Your Agent** (sidebar under Agents, or the quick action) opens a panel pre-seeded with **Ky**. Pick a model: Ky (`ky-Q4_K_M.gguf`), Qwen3-4B, Gemma 2 2B, or the free fallbacks `gemini-flash-latest` and `openrouter/free`. Edit the system prompt, choose a mode, toggle local tools and Lua plugin preferences, then click **Save Agent**. Each profile is written as clean JSON to `%USERPROFILE%\.kyrona\agents\<name>.json`. Saving never starts a model, a server, or the GPU. Saved profiles can be loaded again from the panel.
- Model choices live in `agents.cjs`.

## Robinhood MCP (added 2026-12-20)

- The **Robinhood MCP** quick action opens a panel for the Robinhood Trading MCP (robinhood-trading, Streamable HTTP, https://agent.robinhood.com/mcp/trading). It shows the server URL and mode (read first, isolated MCP account), checks which local clients have it wired (Pi, Codex app, Cursor, Claude Code CLI), and keeps the Kyrona registry .kyrona/mcp-servers.json in sync.
- **Check connection** sends one MCP initialize request with no credentials. A 401 answer means the endpoint is reachable and wants sign-in.
- **Type Pi sign-in command** types the Pi login command for robinhood-trading into a Git Bash tab without pressing Enter, so the one-time OAuth sign-in only starts when you press Enter yourself.
- The panel logic lives in mcp.cjs. It never signs in, sends credentials, starts a model, or touches the GPU.

## Watcher Gate (added 2026-12-20)

- The **Watcher Gate** quick action opens a panel that checks whether a Scout proposal is fully backed by evidence. It shows the five Scout citation skills (citation-discipline, claim-ledger, evidence-grading, timestamp-normalization, proposal-gate) in your local skills folder, whether each is indexed, the total indexed skill count, and whether the local Scout package is present.
- Paste a proposal JSON, or click **Load PASS sample**, **Load FAIL sample** or **Load Scout sample**, then click **Validate Proposal**. The verdict badge shows PASS or FAIL, evidence coverage, claim counts, and every failure with its claim id.
- It accepts skill pack claim objects, skill pack proposals with a claim_ledger, Kyrona Scout proposal.json files that follow proposal.schema.json (CLM, EVD and DRV ids, proposal_gate), and edgar_scout.py bundles (citation_gate).
- Checks: valid JSON, claim ids and statuses, evidence type, source title, locator and source id, quote or output, evidence grade (A1/A2 for Scout proposals, A1/A2/B1/B2 for skill pack proposals), ISO 8601 observed_at and effective_at, stale or inverted timestamps, derived numbers with inputs, formula, unit and computed_at, and self reported gate results. PASS needs evidence coverage of 1.0 and zero failures.
- The logic lives in watcher.cjs. It is deterministic and local: no network, no model, no GPU.

## Terminal Browser (added 2026-12-26)

- The **Browser** quick action launches [`@konaito/terminal-browser`](https://github.com/konaito/terminal-browser) inside the active tab: a real Chromium browser rendered through the Kitty graphics protocol, driven by CDP. The command is typed without Enter so you finish the URL yourself (`npx -y @konaito/terminal-browser open example.com`). First run downloads the package and its Chromium.
- Tabs render Kitty graphics via `@xterm/addon-image` (`kittySupport: true`, alpha stage upstream). Mouse and keyboard go through the PTY like any other TUI app. The browser's chrome, tabs and URL bar are pixel-rendered pages, not text.
- Nothing here changes the security model: the browser runs inside the tab you chose, with your normal permissions, and Kyrona still never forwards other tabs.

## Build on this PC

Requires current Windows x64, Git for Windows in Program Files, Windows PowerShell, the existing workspaces, and Node 22.12+ with npm. The build uses Electron, xterm.js and node-pty. Run `npm ci`, `npm test`, `npm start` or `npm run package`. Package into a fresh `dist` location with the previous build closed. The test suite spawns real shells, checks local paths and expects `pi` on PATH, but never invokes the assistant or any trading tools. Avoid exposing the Electron debugging interface. No server required.

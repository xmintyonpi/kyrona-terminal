# Kyrona Terminal

Personal Windows x64 desktop shell for Ky. Start `dist/Kyrona Terminal-win32-x64/Kyrona Terminal.exe` (keep the whole directory together). This is a local, unsigned build. It runs with your normal Windows permissions and doesn't replace your default terminal.

- **Git Bash** starts in your home directory. `kyrona` prints the shortcuts. `jana`, `markets` and `projects` change directories. `health` reports local system info. `Tab` completes commands; `Ctrl+R` searches the current Bash session. The private Bash startup file does not load your regular dotfiles or save command history to disk.
- **PowerShell** starts without a profile. **Pi assistant** runs the existing `pi` CLI from Projects only when you choose it. It uses its own configuration, extensions and provider. Don't paste secrets into AI prompts. Kyrona does not forward other tabs to Pi.
- **JANA X402** and **Trading** open ordinary Bash sessions at the local project folders in `core.cjs`. Neither starts a server, signs transactions, or places an order. Tabs are independent but not security sandboxes. Commands run for real.
- **F1** shows shortcuts, **Ctrl+Shift+T** opens a shell, **Ctrl+Tab** changes tabs, **Ctrl+Shift+W** asks to close one. Use `exit` for a graceful shell exit; save edits before closing. Font size and layout reset on launch.
- The footer shows system CPU load, memory use and aggregate local adapter rates, including virtual adapters. Rates may include double counting with VPNs; a dash means unavailable. Stats are local, not performance guarantees.

## Build on this PC

Requires current Windows x64, Git for Windows in Program Files, Windows PowerShell, the existing workspaces, and Node 22.12+ with npm. The build uses Electron, xterm.js and node-pty. Run `npm ci`, `npm test`, `npm start` or `npm run package`. Package into a fresh `dist` location with the previous build closed. The test suite spawns real shells, checks local paths and expects `pi` on PATH, but never invokes the assistant or any trading tools. Avoid exposing the Electron debugging interface. No server required.

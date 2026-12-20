# Kyrona Terminal · approved desktop direction B

A Windows terminal for Ky: obsidian surface with the gold compass, quiet ivory Cascadia Mono, a compact animated welcome in the first shell, a left workspace rail, tabs above a real PTY, and CPU, memory and throughput below. Keep the shell visually dominant. Pi is opt-in in its own tab. JANA and Trading only open directories. No global shell/profile changes.

1. Test `core.cjs` profiles and bounds with Node's test runner; use fixed commands, no generic spawn interface. Use per-session Bash history, native completion and Ctrl+R. Test actual ConPTY using node-pty.
2. Implement `main.cjs` + `preload.cjs`: isolated renderer, local content only, PTY lifecycle and stats. Never record keystrokes, credentials or history to a separate log.
3. Implement `index.html`, `styles.css`, `renderer.js` with xterm, session switching, fit, shortcuts, selection copy, guarded paste and keyboard access. Use the existing local compass. Test resizing and session isolation from a fresh Electron window.
4. Package for Windows x64, smoke-test the executable, place a desktop shortcut, verify source archive from a clean extract. No external publication, orders or model prompts.

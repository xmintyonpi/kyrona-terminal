# Private interactive settings for Kyrona Terminal. Does not change ~/.bashrc.
unset HISTFILE
HISTSIZE=3000
HISTCONTROL=ignoreboth
shopt -s checkwinsize
bind 'set completion-ignore-case on'
bind 'set show-all-if-ambiguous on'
bind 'set enable-bracketed-paste on'
PS1='\[\e[38;2;237;198;133m\]ky\[\e[0m\]  \[\e[38;2;203;213;227m\]\w\[\e[0m\]  \[\e[38;2;237;198;133m\]❯\[\e[0m\] '
projects() { cd -- "$HOME/Projects"; }
jana() { cd -- "$KYRONA_JANA"; }
markets() { cd -- "$KYRONA_TRADING"; }
health() { powershell.exe -NoLogo -NoProfile -NonInteractive -Command 'Get-CimInstance Win32_OperatingSystem | Select-Object LastBootUpTime,@{n="Free RAM (GB)";e={[math]::Round($_.FreePhysicalMemory/1MB,1)}}; Get-PSDrive -PSProvider FileSystem | Format-Table Name,Used,Free'; }
kyrona() {
  if [[ ${1:-} == gpu ]]; then
    node "$HOME/.pi/agent/kyrona-unified.mjs" "$@"
    return $?
  fi
  printf '\n  \e[38;2;237;198;133m✧  KYRONA\e[0m   \e[38;2;166;173;186mWelcome back, Ky.\e[0m\n\n'
  printf '  \e[38;2;237;198;133m%-12s\e[0m %s\n' 'jana' 'JANA website' 'markets' 'Trading workspace' 'projects' 'All projects' 'health' 'System health' 'pi' 'AI assistant'
  printf '\n  \e[38;2;166;173;186mTab completes  ·  Ctrl+R history  ·  F1 help\e[0m\n\n'
}
case "$KYRONA_START" in
  shell) kyrona ;;
  pi) unset KYRONA_START; if command -v pi >/dev/null; then pi; else printf 'Pi is not installed.\n'; fi ;;
esac
unset KYRONA_START
# -- Pi safety modes (added 2026-12-19): zero-gpu / cpu / gpu / status --
pi-mode() { python "$HOME/.pi/agent/pi-mode.py" "$@"; }
safety-mode() { pi-mode "$@"; }
zero-gpu() { pi-mode zero "$@"; }
cpu-mode() { pi-mode cpu "$@"; }
gpu-mode() { pi-mode gpu "$@"; }
# -- Kyrona hub (added 2026-12-19): menu + commands for fixes, tests, tools, modes, configs --
ky() { python "$HOME/.pi/agent/kyrona-hub.py" "$@"; }
kmenu() { python "$HOME/.pi/agent/kyrona-hub.py" "$@"; }
kyrona-menu() { python "$HOME/.pi/agent/kyrona-hub.py" "$@"; }
# -- Pi memory (added 2026-12-19): 3-tier SQLite memory (working / project / personal) --
pi-mem() { python "$HOME/.pi/agent/memory/pi-mem.py" "$@"; }
kmem() { python "$HOME/.pi/agent/memory/pi-mem.py" "$@"; }

#!/bin/sh
# Claude Code status line: dir | git branch | plan usage (5h/7d) | context %
INPUT=$(cat)
# Cache the latest input per session for hyper-session-sidebar (usage and context %).
SID=$(printf '%s' "$INPUT" | jq -r '.session_id // empty' 2>/dev/null)
if [ -n "$SID" ]; then
  CACHE="$HOME/.cache/claude-statusline"
  mkdir -p "$CACHE" && printf '%s' "$INPUT" > "$CACHE/.$SID.tmp" && mv -f "$CACHE/.$SID.tmp" "$CACHE/$SID.json"
fi
# Optional per-machine hook (e.g. usage reporting): receives the same JSON on stdin.
[ -f "$HOME/.claude/statusline.local.sh" ] && printf '%s' "$INPUT" | /bin/sh "$HOME/.claude/statusline.local.sh" >/dev/null 2>&1

DIR=$(printf '%s' "$INPUT" | jq -r '.workspace.current_dir // .cwd // empty')
CTX=$(printf '%s' "$INPUT" | jq -r '.context_window.used_percentage // empty')
R5=$(printf '%s' "$INPUT" | jq -r '.rate_limits.five_hour.used_percentage // empty')
R5_AT=$(printf '%s' "$INPUT" | jq -r '.rate_limits.five_hour.resets_at // empty')
R7=$(printf '%s' "$INPUT" | jq -r '.rate_limits.seven_day.used_percentage // empty')
R7_AT=$(printf '%s' "$INPUT" | jq -r '.rate_limits.seven_day.resets_at // empty')

DIM='\033[2m'; RESET='\033[0m'
BLUE='\033[34m'; MAGENTA='\033[35m'; GREEN='\033[32m'; YELLOW='\033[33m'; RED='\033[31m'
SEP="${DIM} │ ${RESET}"

OUT=""
# append a segment, adding the separator only between segments
add() { if [ -n "$OUT" ]; then OUT="${OUT}${SEP}$1"; else OUT="$1"; fi; }

[ -n "$DIR" ] && add "${BLUE}$(basename "$DIR")${RESET}"

if [ -n "$DIR" ]; then
  BRANCH=$(git -C "$DIR" symbolic-ref --short HEAD 2>/dev/null || git -C "$DIR" rev-parse --short HEAD 2>/dev/null)
  if [ -n "$BRANCH" ]; then
    DIRTY=""
    [ -n "$(git -C "$DIR" status --porcelain 2>/dev/null | head -1)" ] && DIRTY="*"
    add "${MAGENTA} ${BRANCH}${DIRTY}${RESET}"
  fi
fi

# usage color: green < 50 <= yellow < 80 <= red
pct_color() { if [ "$1" -ge 80 ]; then printf '%s' "$RED"; elif [ "$1" -ge 50 ]; then printf '%s' "$YELLOW"; else printf '%s' "$GREEN"; fi; }

if [ -n "$R5" ]; then
  P=$(printf '%.0f' "$R5")
  AT=""; [ -n "$R5_AT" ] && AT="${DIM} ↻$(date -r "$R5_AT" +%H:%M)${RESET}"
  add "$(pct_color "$P")5h ${P}%${RESET}${AT}"
fi
if [ -n "$R7" ]; then
  P=$(printf '%.0f' "$R7")
  AT=""; [ -n "$R7_AT" ] && AT="${DIM} ↻$(date -r "$R7_AT" +%m/%d)${RESET}"
  add "$(pct_color "$P")7d ${P}%${RESET}${AT}"
fi
if [ -n "$CTX" ]; then
  P=$(printf '%.0f' "$CTX")
  add "$(pct_color "$P")ctx ${P}%${RESET}"
fi

# second line: conversation title (/rename title first, then auto title)
TRANSCRIPT=$(printf '%s' "$INPUT" | jq -r '.transcript_path // empty')
TITLE=""
if [ -n "$TRANSCRIPT" ] && [ -f "$TRANSCRIPT" ]; then
  TITLE=$(grep '"type":"custom-title"' "$TRANSCRIPT" 2>/dev/null | tail -1 | jq -r '.customTitle // empty' 2>/dev/null)
  [ -z "$TITLE" ] && TITLE=$(grep '"type":"ai-title"' "$TRANSCRIPT" 2>/dev/null | tail -1 | jq -r '.aiTitle // empty' 2>/dev/null)
fi

[ -n "$TITLE" ] && printf '%b\n' "\033[1;96m${TITLE}${RESET}"
printf '%b\n' "$OUT"

#!/bin/bash
# 사용법: agent-state.sh <tool> <state>   (state: running | waiting | done | idle)
# Claude Code·Codex 훅에서 호출한다. 부모 프로세스를 거슬러 올라가 tty를 찾고,
# hyper-session-sidebar 플러그인이 읽는 상태 시퀀스를 그 tty에 쓴다.
cat >/dev/null
[ "$TERM_PROGRAM" = "Hyper" ] || exit 0
tool=$1 state=$2
pid=$PPID
for _ in 1 2 3 4 5 6; do
  tty=$(ps -o tty= -p "$pid" 2>/dev/null | tr -d ' ')
  if [ -n "$tty" ] && [ "$tty" != "??" ]; then
    printf '\033]7777;agent=%s;state=%s\007' "$tool" "$state" > "/dev/$tty" 2>/dev/null
    exit 0
  fi
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
  [ -z "$pid" ] || [ "$pid" -le 1 ] && exit 0
done
exit 0

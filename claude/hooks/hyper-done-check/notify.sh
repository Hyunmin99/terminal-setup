#!/bin/bash
# Claude Code를 띄운 Hyper pane에 체크 표시를 요청한다.
# 부모 프로세스를 거슬러 올라가 tty를 찾고, 그 tty에 hyper-done-check 플러그인이 인식하는 시퀀스를 쓴다.
cat >/dev/null
[ "$TERM_PROGRAM" = "Hyper" ] || exit 0
pid=$PPID
for _ in 1 2 3 4 5 6; do
  tty=$(ps -o tty= -p "$pid" 2>/dev/null | tr -d ' ')
  if [ -n "$tty" ] && [ "$tty" != "??" ]; then
    printf '\033]7777;done\007' > "/dev/$tty" 2>/dev/null
    exit 0
  fi
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
  [ -z "$pid" ] || [ "$pid" -le 1 ] && exit 0
done
exit 0

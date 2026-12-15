# hyper-session-sidebar

Hyper 상단 탭을 오른쪽 세로 세션 사이드바로 바꾸는 로컬 플러그인. `~/.hyper.js`의 `localPlugins`에 이름을 넣어 불러온다.

## 조작

| 동작 | 방법 |
| --- | --- |
| 새 세션 | 사이드바 위 `+`, 또는 기존 `cmd+T` |
| 전환 | 항목 클릭, 또는 기존 `cmd+1~9`, `cmd+shift+[ / ]` (사이드바 순서를 따름) |
| 이름 변경 | 더블클릭 또는 hover 후 연필. 비우고 Enter면 자동 이름으로 돌아감 |
| 아이콘 변경 | 항목 왼쪽 아이콘 클릭 |
| 순서 변경 | 드래그 앤 드롭 |
| 너비 조절 | 사이드바 왼쪽 가장자리 드래그, 더블클릭하면 220px |
| 접기 | `cmd+B` 또는 위쪽 사이드바 버튼 |
| 다음 입력 대기 창 | `cmd+shift+J` 또는 「입력 대기 N」 클릭 |
| 마지막 답변 보기 | Claude 창 행에 마우스를 올림 |

이름·아이콘·순서는 Hyper를 다시 켜면 초기화된다(Hyper가 세션을 복원하지 않기 때문). 너비와 접힘 상태는 유지된다.

## 사용량·컨텍스트

- Claude: `claude/statusline.sh`가 statusline 입력을 `~/.cache/claude-statusline/<session_id>.json`에 남긴다. 5h·7d 사용률과 창별 ctx를 여기서 읽는다.
- Codex: 가장 최근 `~/.codex/sessions/.../rollout-*.jsonl`의 `rate_limits`를 읽는다.
- 막대 색: 50% 미만 라임, 80% 미만 주황, 그 이상 빨강.

## 캐릭터

Claude는 주황 캐릭터, Codex는 로봇. 실행 중(뛰기), 입력 대기(손 흔들기), 완료(만세), 쉬는 중(가만히), 15분 넘게 쉬면 잠. 화면 움직임 줄이기 설정이면 멈춘 그림으로 보인다.

## 에이전트 상태

`hooks/agent-state.sh <tool> <state>`가 자기 tty에 `ESC ] 7777 ; agent=<tool> ; state=<state> BEL`을 쓰면 플러그인이 읽고 터미널 출력에서는 지운다.

| state | 표시 | Claude Code 훅 | Codex 훅 |
| --- | --- | --- | --- |
| running | 실행 중 | UserPromptSubmit, PreToolUse, PostToolUse | UserPromptSubmit, PreToolUse, PostToolUse |
| waiting | 입력 대기 | PermissionRequest, Notification(permission_prompt, elicitation_dialog) | PermissionRequest |
| done | 완료 (그 세션을 열거나 입력하면 지움) | Stop, StopFailure | Stop |
| idle | 표시 없음 | SessionEnd | Interrupt, SessionEnd |

새 도구를 붙이려면 `index.js`의 `AGENTS`에 이름을 넣고, 그 도구의 훅에서 `agent-state.sh <이름> <state>`를 호출한다.

## 되돌리기

`~/.hyper.js`의 `localPlugins`에서 `"hyper-session-sidebar"`를 빼고, `~/.claude/settings.json`·`~/.codex/hooks.json`에서 `agent-state.sh`가 들어간 항목을 지운다.

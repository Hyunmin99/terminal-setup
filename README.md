# terminal-setup

macOS에서 쓰는 Hyper 터미널, zsh, Claude Code 상태줄 설정입니다.
새 기기에서 레포를 받고 설치 스크립트를 한 번 실행하면 같은 환경이 됩니다.

## 들어 있는 것

| 경로 | 내용 |
|---|---|
| `hyper/.hyper.js` | 검은 배경, MesloLGS Nerd Font, 라임색 커서·선택 영역, 포커스된 pane만 라임색 테두리를 그리고 나머지는 흐리게 표시 |
| `hyper/plugins/hyper-done-check` | Claude Code가 응답을 끝내거나 알림을 보내면 그 pane 가운데에 체크 표시를 띄웁니다. 그 pane에 포커스하거나 입력하면 사라집니다 |
| `hyper/plugins/hyper-block-close-maximized` | `hyper-pane`으로 최대화한 pane에서는 `cmd+w`를 막습니다. 최대화한 pane을 닫으면 나머지 분할 창이 숨은 채 빈 창만 남기 때문입니다 |
| `hyper/plugins/hyper-session-sidebar` | 상단 탭 대신 오른쪽 세션 사이드바. 분할 창별 Claude Code 세션 이름, 폴더와 브랜치, 실행 중·입력 대기·완료 상태(픽셀 캐릭터), 컨텍스트 사용률, Claude·Codex 사용량을 보여 줍니다. 자세한 내용은 플러그인 폴더의 README |
| `zsh/.zshrc` | Oh My Zsh, starship 프롬프트, zoxide, 자동완성과 구문 강조 플러그인 |
| `claude/statusline.sh` | Claude Code 상태줄: 폴더, git 브랜치, 5시간·7일 사용량, 컨텍스트 사용률, 대화 제목. 받은 입력을 `~/.cache/claude-statusline/`에 남겨 사이드바가 사용량을 읽게 합니다 |
| `claude/hooks/hyper-done-check/notify.sh` | `hyper-done-check`에 체크 표시를 요청하는 훅 |
| `git/ignore` | git 전역 ignore |

## 설치

```bash
git clone https://github.com/Hyunmin99/terminal-setup.git ~/terminal-setup
cd ~/terminal-setup
brew bundle                 # starship, zoxide, jq, Hyper, MesloLGS Nerd Font
sh -c "$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"  # Oh My Zsh가 없을 때만
./install.sh
```

`install.sh`는 각 파일을 원래 위치에 심볼릭 링크로 연결합니다. 이미 파일이 있으면 `<이름>.bak`으로 옮긴 뒤 연결합니다.
링크 방식이라 설정을 고치면 이 레포의 파일이 바로 바뀌고, 커밋만 하면 됩니다.

설치 뒤에 다음을 직접 해야 합니다.

1. `claude/settings.example.json`의 `statusLine`과 `hooks`(체크 표시, 사이드바 상태)를 `~/.claude/settings.json`에 합칩니다. 이 파일에는 다른 설정도 섞여 있어서 통째로 링크하지 않습니다.
2. Codex도 쓰면 `~/.codex/hooks.json`에 같은 상태 훅을 넣습니다. 이벤트별 상태는 사이드바 README의 표를 따르고, 넣은 뒤 Codex에서 훅을 승인해야 실행됩니다.
3. Hyper를 다시 시작합니다. `.hyper.js`의 `plugins` 목록에 있는 npm 플러그인은 Hyper가 처음 실행될 때 받습니다.

## 기기마다 다른 설정

API 토큰이나 특정 프로젝트 폴더로 가는 alias는 `~/.zshrc.local`에 둡니다. `.zshrc`가 마지막에 이 파일을 읽고, 이 파일은 레포에 올리지 않습니다.
형식은 [`zsh/.zshrc.local.example`](zsh/.zshrc.local.example)을 보세요.

상태줄 입력을 다른 도구에도 넘겨야 하면(사용량 보고 등) `~/.claude/statusline.local.sh`를 만듭니다. `statusline.sh`가 같은 JSON을 이 파일의 표준 입력으로 넘깁니다.

## License

MIT

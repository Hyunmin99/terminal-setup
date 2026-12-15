#!/bin/bash
# Links each config file in this repo to its home location.
# An existing file is moved to <name>.bak before linking.
set -e
REPO="$(cd "$(dirname "$0")" && pwd)"

link() {
  local src="$REPO/$1" dst="$2"
  mkdir -p "$(dirname "$dst")"
  if [ -e "$dst" ] && [ ! -L "$dst" ]; then mv "$dst" "$dst.bak"; echo "backup: $dst.bak"; fi
  ln -sfn "$src" "$dst"
  echo "linked: $dst"
}

link hyper/.hyper.js                          "$HOME/.hyper.js"
link hyper/plugins/hyper-done-check            "$HOME/.hyper_plugins/local/hyper-done-check"
link hyper/plugins/hyper-block-close-maximized "$HOME/.hyper_plugins/local/hyper-block-close-maximized"
link hyper/plugins/hyper-session-sidebar      "$HOME/.hyper_plugins/local/hyper-session-sidebar"
link zsh/.zshrc                               "$HOME/.zshrc"
link git/ignore                               "$HOME/.config/git/ignore"
link claude/statusline.sh                     "$HOME/.claude/statusline.sh"
link claude/hooks/hyper-done-check            "$HOME/.claude/hooks/hyper-done-check"

# zsh plugins listed in .zshrc
CUSTOM="${ZSH_CUSTOM:-$HOME/.oh-my-zsh/custom}/plugins"
for p in zsh-autosuggestions zsh-syntax-highlighting; do
  [ -d "$CUSTOM/$p" ] || git clone --depth 1 "https://github.com/zsh-users/$p" "$CUSTOM/$p"
done

echo
echo "Next: merge claude/settings.example.json into ~/.claude/settings.json, then restart Hyper."

export PATH="$HOME/.local/bin:$PATH"

# Oh My Zsh (theme is off; starship draws the prompt)
export ZSH="$HOME/.oh-my-zsh"
ZSH_THEME=""
plugins=(git zsh-autosuggestions zsh-syntax-highlighting)
source $ZSH/oh-my-zsh.sh

# Bun / npm global bin
export BUN_INSTALL="$HOME/.bun"
export PATH="$BUN_INSTALL/bin:$PATH"
command -v npm >/dev/null && export PATH="$(npm config get prefix)/bin:$PATH"

# Prompt & navigation
eval "$(starship init zsh)"
eval "$(zoxide init zsh)"

# Editor: VS Code (git commit, Claude Code Ctrl+G, etc.)
export PATH="$PATH:/Applications/Visual Studio Code.app/Contents/Resources/app/bin"
export EDITOR="code --wait"
export VISUAL="code --wait"

# Machine-specific aliases and secrets (not in this repo)
[ -f "$HOME/.zshrc.local" ] && source "$HOME/.zshrc.local"

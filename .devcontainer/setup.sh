#!/usr/bin/env bash
# PlayPal dev environment setup.
# Runs automatically when a GitHub Codespace boots (postCreateCommand), and also
# works as a manual installer on any Ubuntu machine. Safe to re-run.
set -euo pipefail

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

# npm global installs sometimes need sudo in a container.
global_npm() {
  npm install -g "$@" || { echo "   retrying with sudo"; sudo npm install -g "$@"; }
}

say "Checking Node.js (Gemini CLI needs version 20 or newer)"
if ! have node; then
  echo "Node.js is missing. On Codespaces it is preinstalled. On a plain VM, install Node 20+ first."
  exit 1
fi
node -v

say "Installing Bun (this repo's test runner)"
have bun || global_npm bun
bun --version

say "Installing Gemini CLI"
global_npm @google/gemini-cli
gemini --version

say "Installing Cloudflare Wrangler"
global_npm wrangler
wrangler --version

say "Installing GitHub CLI"
if ! have gh; then
  sudo install -d -m 0755 /usr/share/keyrings
  curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    | sudo tee /usr/share/keyrings/githubcli-archive-keyring.gpg >/dev/null
  sudo chmod go+r /usr/share/keyrings/githubcli-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    | sudo tee /etc/apt/sources.list.d/github-cli.list >/dev/null
  sudo apt-get update -qq
  sudo apt-get install -y -qq gh
fi
gh --version | head -1

say "Writing the Gemini CLI MCP config for Cloudflare"
mkdir -p "$HOME/.gemini"

# A Cloudflare API token is optional. If you paste one here it is used straight
# away. If you press Enter, we skip it and you will sign in later with
# /mcp auth inside Gemini CLI.
CF_TOKEN=""
if [ -t 0 ]; then
  printf 'Paste a Cloudflare API token (press Enter to skip): '
  read -r CF_TOKEN || true
  printf '\n'
fi

if [ -n "$CF_TOKEN" ]; then
  cat > "$HOME/.gemini/settings.json" <<JSON
{
  "mcpServers": {
    "cloudflare-api": {
      "httpUrl": "https://mcp.cloudflare.com/mcp",
      "headers": {
        "Authorization": "Bearer $CF_TOKEN"
      }
    }
  }
}
JSON
else
  cat > "$HOME/.gemini/settings.json" <<'JSON'
{
  "mcpServers": {
    "cloudflare-api": {
      "httpUrl": "https://mcp.cloudflare.com/mcp"
    }
  }
}
JSON
fi
echo "wrote $HOME/.gemini/settings.json"

say "Installing the project's dependencies"
if [ -f package.json ]; then
  bun install --frozen-lockfile
else
  echo "Not inside the repo, so 'bun install' is skipped."
fi

say "Setup finished"
cat <<'TXT'
  Still to do, once each:

  1.  gh auth login
      Shows a one-time code. Open the link on your phone, type the code, done.

  2.  wrangler login
      Shows a link. Open it on your phone, click Allow, paste the token back.

  3.  gemini
      Then inside Gemini CLI type:  /mcp auth
TXT

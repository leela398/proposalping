#!/usr/bin/env bash
set -euo pipefail

# Fails if ProposalPing code or package.json references any AI/LLM SDK or AI API key.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

FAIL=0

check_pattern() {
  local label="$1"
  local pattern="$2"
  local matches
  matches=$(grep -rnE --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.git --exclude=package-lock.json --exclude=check-no-ai.sh --exclude='*.md' "$pattern" package.json src views public scripts api 2>/dev/null || true)
  if [ -n "$matches" ]; then
    echo "[FAIL] Found forbidden AI reference ($label):"
    echo "$matches"
    FAIL=1
  else
    echo "[PASS] No $label references found."
  fi
}

check_pattern "OpenAI SDK / key" "openai|OPENAI_API_KEY"
check_pattern "Anthropic SDK / key" "@anthropic-ai|\"anthropic\"|ANTHROPIC_API_KEY"
check_pattern "Google Generative AI SDK / key" "@google/generative-ai|@google/genai|GEMINI_API_KEY|GOOGLE_AI_API_KEY"
check_pattern "LangChain" "langchain"
check_pattern "Generic AI API_KEY" "(LLM|AI|CLAUDE|GPT|GEMINI|GROQ|MISTRAL|COHERE)_API_KEY"

if [ "$FAIL" -ne 0 ]; then
  echo "check-no-ai failed!"
  exit 1
fi

echo "check-no-ai passed: zero AI SDKs or AI API keys in codebase."

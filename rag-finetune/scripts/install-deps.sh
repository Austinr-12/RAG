#!/usr/bin/env bash
# Install the Python dependencies into the ragft venv. Run inside Ubuntu:
#
#   bash scripts/install-deps.sh                      # foreground, installs the locked versions
#   bash scripts/install-deps.sh --refresh            # re-resolve from pyproject.toml and rewrite the lock
#   nohup bash scripts/install-deps.sh > ~/install.log 2>&1 &   # background, log ends with INSTALL_OK / INSTALL_FAILED
#
# requirements.lock.txt is the record of the versions the measurements were
# taken on, so the default run installs exactly that set and leaves the file
# alone. Only --refresh (or a missing lock) resolves again: vllm goes first
# because it pins its own torch build; everything else then resolves against
# that torch instead of dragging in a second one, and the result is frozen
# back to the lock without the machine-specific editable line.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
VENV="${VENV:-$HOME/.venvs/ragft}"
CODE="${CODE:-/mnt/d/dev/RAG/rag-finetune}"
trap 'echo INSTALL_FAILED' ERR

cd "$CODE"
if [[ -f requirements.lock.txt && "${1:-}" != "--refresh" ]]; then
  # grep: a lock written before this change may still carry an "-e <path>" line.
  grep -v '^-e ' requirements.lock.txt | uv pip install --python "$VENV" -r -
  uv pip install --python "$VENV" --no-deps -e .
else
  uv pip install --python "$VENV" vllm
  uv pip install --python "$VENV" -e .
  uv pip freeze --python "$VENV" --exclude-editable > requirements.lock.txt
fi
"$VENV/bin/python" - <<'PY'
import torch, transformers, trl, peft, bitsandbytes, vllm
print("torch", torch.__version__, "cuda", torch.version.cuda, "available", torch.cuda.is_available())
print("transformers", transformers.__version__, "| trl", trl.__version__, "| peft", peft.__version__,
      "| bitsandbytes", bitsandbytes.__version__, "| vllm", vllm.__version__)
PY
echo INSTALL_OK

"""Run LeadFlow n8n locally with its own storage and runner port."""

import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / ".local"
LOCAL = DATA
if not (LOCAL / "runtime/node_modules/n8n/bin/n8n").is_file():
    LOCAL = ROOT.parent / "OnboardNow/.local"
os.environ.update(
    N8N_USER_FOLDER=str(DATA / "automation"),
    N8N_PORT="5689",
    N8N_LISTEN_ADDRESS="127.0.0.1",
    N8N_HOST="127.0.0.1",
    N8N_DIAGNOSTICS_ENABLED="false",
    N8N_VERSION_NOTIFICATIONS_ENABLED="false",
    N8N_TEMPLATES_ENABLED="false",
    N8N_PERSONALIZATION_ENABLED="false",
    N8N_DISABLE_UI="true",
    N8N_PUBLIC_API_DISABLED="true",
    EXECUTIONS_DATA_SAVE_ON_SUCCESS="none",
    GENERIC_TIMEZONE="Asia/Manila",
    N8N_RUNNERS_BROKER_PORT="5690",
)
cmd = ["node", LOCAL / "runtime/node_modules/n8n/bin/n8n"]
subprocess.run(
    [
        *cmd,
        "import:workflow",
        "--separate",
        "--input=" + str(ROOT / "workflows"),
    ],
    check=True,
)
for f in (ROOT / "workflows").glob("*.json"):
    subprocess.run([*cmd, "publish:workflow", "--id=" + f.stem], check=True)
cmd.append("start")
subprocess.run(cmd, check=True)

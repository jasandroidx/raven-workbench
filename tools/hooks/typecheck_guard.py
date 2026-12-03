#!/usr/bin/env python3
"""
PostToolUse typecheck hook: runs typecheck on the project after Edit/Write/MultiEdit.
Only runs in the raven-workbench project.
"""

import json
import subprocess
import sys
import os

# Read hook input from stdin
input_data = json.load(sys.stdin)
tool_name = input_data.get("tool_name", "")
tool_input = input_data.get("tool_input", {})

# Only run in raven-workbench project
project_dir = os.environ.get("CLAUDE_PROJECT_DIR", "")
if "raven-workbench" not in project_dir:
    sys.exit(0)

# Only run after file edits
if tool_name not in ("Edit", "Write", "MultiEdit"):
    sys.exit(0)

# Run typecheck command
try:
    result = subprocess.run(
        ["npm", "run", "typecheck"],
        cwd=project_dir,
        capture_output=True,
        text=True,
        timeout=60
    )
    if result.returncode != 0:
        print("TYPECHECK FAILED after edit:")
        print(result.stdout)
        print(result.stderr)
        sys.exit(1)
    else:
        print("Typecheck passed")
        sys.exit(0)
except subprocess.TimeoutExpired:
    print("Typecheck timed out")
    sys.exit(1)
except FileNotFoundError:
    # npm not available, skip
    sys.exit(0)

"""The `devstory` command of the PyPI package: run the bundled JavaScript app with Node."""

import os
import shutil
import signal
import subprocess
import sys

# The wheel puts the JavaScript app beside this file (see pyproject.toml).
SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app", "cli", "devstory.js")
MIN_NODE = (18, 17)  # keep in step with "engines" in package.json


class NodeError(Exception):
    pass


def find_node():
    """Return the path of a Node new enough to run devstory."""
    need = "devstory needs Node.js %d.%d or newer" % MIN_NODE
    node = shutil.which("node")
    if not node:
        raise NodeError(need + ", and `node` was not found on PATH. Install it from https://nodejs.org")
    try:
        found = subprocess.check_output([node, "--version"], stdin=subprocess.DEVNULL).decode().strip()
        version = tuple(int(part) for part in found.lstrip("v").split(".")[:2])
    except (OSError, subprocess.CalledProcessError, ValueError):
        raise NodeError(need + ", and `%s --version` did not work." % node)
    if version < MIN_NODE:
        raise NodeError(need + "; %s is %s." % (node, found))
    return node


def main():
    try:
        node = find_node()
    except NodeError as err:
        # stderr, because `devstory mcp` uses stdout for the protocol
        print("devstory: %s" % err, file=sys.stderr)
        return 1
    command = [node, SCRIPT] + sys.argv[1:]
    if os.name != "nt":
        os.execv(node, command)  # Node replaces this process, so signals reach it directly
    # Windows has no real exec, so wait. The child shares our stdin, stdout and stderr.
    child = subprocess.Popen(command)
    # Ctrl+C reaches both processes; let Node decide how to stop (`devstory run` stops its agents).
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    return child.wait()

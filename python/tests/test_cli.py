"""Run against the installed package: python -m unittest discover -s python/tests"""

import io
import subprocess
import sys
import unittest
from contextlib import redirect_stderr
from unittest import mock

from devstory import cli


class FindNode(unittest.TestCase):
    def run_main(self, which, version=None):
        err = io.StringIO()
        with mock.patch.object(cli.shutil, "which", return_value=which), \
                mock.patch.object(cli.subprocess, "check_output", return_value=version), \
                redirect_stderr(err):
            code = cli.main()
        return code, err.getvalue()

    def test_node_missing(self):
        code, err = self.run_main(None)
        self.assertEqual(code, 1)
        self.assertIn("not found on PATH", err)

    def test_node_too_old(self):
        code, err = self.run_main("node", b"v16.20.2\n")
        self.assertEqual(code, 1)
        self.assertIn("v16.20.2", err)


class Installed(unittest.TestCase):
    def run_cli(self, *args):
        return subprocess.run([sys.executable, "-m", "devstory"] + list(args), stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)

    def test_runs_the_bundled_app(self):
        result = self.run_cli("help")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("devstory mcp", result.stdout)

    def test_passes_the_exit_code_through(self):
        self.assertEqual(self.run_cli("setup", "no-such-agent").returncode, 1)


if __name__ == "__main__":
    unittest.main()

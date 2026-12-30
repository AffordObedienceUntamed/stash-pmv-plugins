"""Static checks ("dev check"): Python compiles, JavaScript parses, shared files are in sync. Changes nothing."""
import filecmp
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = {".git", ".cache", "__pycache__", "node_modules", "dist", "_site", "out"}
problems = []


def files(top, ext):
    for folder, dirs, names in os.walk(top):
        dirs[:] = [d for d in dirs if d not in SKIP]
        for n in names:
            if n.endswith(ext):
                yield os.path.join(folder, n)


def check_python():
    for path in files(ROOT, ".py"):
        with open(path, "rb") as f:
            try:
                compile(f.read(), path, "exec")
            except SyntaxError as e:
                problems.append(f"{os.path.relpath(path, ROOT)}:{e.lineno}: {e.msg}")


# Parses each file without running it. Files are modules or classic scripts, so either may fit.
PARSE_JS = r"""
const fs = require("fs"), vm = require("vm");
for (const f of fs.readFileSync(0, "utf8").split("\n").filter(Boolean)) {
  const code = fs.readFileSync(f, "utf8");
  try { new vm.SourceTextModule(code, { identifier: f }); } catch (e) {
    try { new vm.Script(code, { filename: f }); }
    catch (e2) {
      const err = /^\s*(import|export)\b/m.test(code) ? e : e2;
      const line = (err.stack.match(/:(\d+)\n/) || [])[1];
      console.log(f + (line ? ":" + line : "") + ": " + err.message);
    }
  }
}
"""


def check_javascript():
    js = "\n".join(files(os.path.join(ROOT, "plugins"), ".js"))
    r = subprocess.run(["node", "--no-warnings", "--experimental-vm-modules", "-e", PARSE_JS], input=js, capture_output=True, text=True)
    if r.returncode:
        problems.append("JavaScript check failed to run: " + r.stderr.strip())
    problems.extend(line.replace(ROOT + os.sep, "") for line in r.stdout.splitlines())


def check_sync():
    """What the GitHub workflow checks too, but on a copy: the repo itself is not touched."""
    with tempfile.TemporaryDirectory() as tmp:
        for d in ("plugins", "tools"):
            shutil.copytree(os.path.join(ROOT, d), os.path.join(tmp, d), ignore=shutil.ignore_patterns(*SKIP))
        subprocess.run([sys.executable, os.path.join(tmp, "tools", "build.py"), "--sync-only"], check=True, stdout=subprocess.DEVNULL)
        for path in files(os.path.join(tmp, "plugins"), ""):
            rel = os.path.relpath(path, tmp)
            mine = os.path.join(ROOT, rel)
            if not os.path.exists(mine) or not filecmp.cmp(path, mine, shallow=False):
                problems.append(f"{rel}: not in sync. Run: python tools/build.py --sync-only")


for name, check in (("Python", check_python), ("JavaScript", check_javascript), ("Shared files", check_sync)):
    before = len(problems)
    check()
    print(f"{'ok  ' if len(problems) == before else 'FAIL'} {name}")
for p in problems:
    print("  " + p)
sys.exit(1 if problems else 0)

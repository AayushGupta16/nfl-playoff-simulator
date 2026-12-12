# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = ["numpy==2.3.5", "scikit-learn==1.7.2", "xgboost==3.1.2"]
# ///
"""Reproduce the offline comparison with uv run. The browser does not require Python."""

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from importlib.util import find_spec
from pathlib import Path

here = Path(__file__).resolve().parent
mode = sys.argv[1:]
deep = mode == ["--deep"]
if mode not in ([], ["--deep"], ["--factors"]):
    raise SystemExit("Usage: run.py [--deep | --factors]")
env = os.environ.copy()
if sys.platform == "darwin":
    bundled = Path(find_spec("sklearn").origin).parent / ".dylibs"
    if (bundled / "libomp.dylib").exists():
        env["DYLD_LIBRARY_PATH"] = os.pathsep.join(
            filter(None, [str(bundled), env.get("DYLD_LIBRARY_PATH")])
        )
if mode == ["--factors"]:
    subprocess.run([sys.executable, str(here.parent / "eloFactors" / "evaluate.py")], check=True, env=env)
    sys.exit(0)

for script in ["test_forecast.py", "forecast.py", "score.py"]:
    subprocess.run([sys.executable, str(here / script)], check=True, env=env)


if deep:
    for script in ["test_context.py", "experiment.py"]:
        subprocess.run(
            [sys.executable, str(here.parent / "deep" / script)], check=True, env=env
        )


def replay_year(year):
    subprocess.run(
        ["node", str(here / "replay.mjs"), *(["--deep"] if deep else []), str(year)],
        check=True,
    )


with ThreadPoolExecutor(max_workers=3) as workers:
    list(workers.map(replay_year, range(2021, 2026)))
if not deep:
    subprocess.run(["node", str(here / "prospective.mjs")], check=True)
report = here.parent / "deep" / "report.py" if deep else here / "report.py"
subprocess.run([sys.executable, str(report)], check=True, env=env)

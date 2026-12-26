"""Prepare Zotero 11 multi-tab tests. Dispatch with zotero-smoke-rdp.py --test-name NAME."""
import argparse
import json
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parents[1]


def setup(name, port):
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    package = ROOT / "output" / f"reading-flow-{manifest['version']}.xpi"
    prepare = runpy.run_path(str(ROOT / "tests/zotero-hot-upgrade-setup.py"))["setup"]
    prepare(None, None, package, name, port=port, single=True)
    folder = ROOT / "tmp" / name
    result = folder / "result.json"
    settings = json.loads(result.read_text(encoding="utf-8"))
    settings["scenario"] = "zotero-11-library-tabs"
    result.write_text(json.dumps(settings, indent=2), encoding="utf-8")
    source = (ROOT / "tests/zotero-11-bootstrap.js").read_text(encoding="utf-8")
    source = source.replace("__TEST_SETTINGS__", json.dumps(settings))
    (folder / "runner.js").write_text(
        'const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");\n'
        + source + '\nZotero.__readingFlowSmokePromise = runSmokeTest();\n', encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test-name", default="zotero-test-library-tabs")
    parser.add_argument("--port", type=int, default=9223)
    args = parser.parse_args()
    setup(args.test_name, args.port)

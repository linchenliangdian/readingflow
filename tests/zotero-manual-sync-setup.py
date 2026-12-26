"""Prepare an isolated manual-sync test for the original upgrade or the current build."""
from pathlib import Path
import argparse
import json
import runpy

ROOT = Path(__file__).resolve().parents[1]


def setup(name, current=False):
    prepare = runpy.run_path(str(ROOT / 'tests/zotero-hot-upgrade-setup.py'))['setup']
    if current:
        version = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))['version']
        prepare(None, None, ROOT / f'output/reading-flow-{version}.xpi', name, single=True)
    else:
        prepare(ROOT / 'output/reading-flow-2.2.4.xpi', None,
                ROOT / 'output/reading-flow-2.2.5.xpi', name)
    folder = ROOT / 'tmp' / name
    source = (ROOT / 'tests/zotero-manual-sync-bootstrap.js').read_text(encoding='utf-8')
    for token, value in {
        '__EXPECTED_PROFILE__': str(folder / 'profile'), '__EXPECTED_DATA__': str(folder / 'data'),
        '__RESULT_PATH__': str(folder / 'result.json'),
        '__PACKAGE_STAGES__': json.loads((folder / 'package-stages.json').read_text(encoding='utf-8')),
    }.items():
        source = source.replace(token, json.dumps(value))
    (folder / 'runner.js').write_text(
        'const { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");\n'
        + source + '\nZotero.__readingFlowSmokePromise=runSmokeTest();\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--test-name')
    parser.add_argument('--current', action='store_true', help='Test the current XPI without installing legacy versions')
    args = parser.parse_args()
    setup(args.test_name or ('zotero-test-current' if args.current else 'zotero-test-v225'), args.current)

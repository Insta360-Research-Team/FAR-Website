"""Bundle the viewer and refresh content-based cache keys for the static site."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def fingerprint(path):
    digest = hashlib.sha256()
    files = sorted(path.iterdir()) if path.is_dir() else [path]
    for asset in files:
        if asset.name.startswith('.') or not asset.is_file():
            continue
        digest.update(asset.name.encode() + b'\0')
        with asset.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
    return digest.hexdigest()[:12]


def update_versions():
    index = ROOT / 'index.html'
    html = index.read_text()
    for name in ('site.css', 'assets/viewer.js', 'toc.js'):
        version = fingerprint(ROOT / name)
        html, count = re.subn(rf'"{re.escape(name)}(?:\?v=[\da-f]+)?"', f'"{name}?v={version}"', html)
        if count != 1:
            raise ValueError(f'Expected exactly one reference to {name}')

    # A scene is a single release unit. A changed timeline must never be paired
    # with an older binary cloud, marker sheet, video or depth sequence.
    def scene_version(match):
        scene = ROOT / 'assets/replay' / match[1]
        captures = len(json.loads((scene / 'timeline.json').read_text())['anchors'])
        return f'<option value="{scene.name}" data-version="{fingerprint(scene)}" data-captures="{captures}"'

    start = html.index('<select id="run"')
    end = html.index('</select>', start)
    menu = re.sub(r'<option value="([a-z0-9_]+)"(?: data-version="[a-f0-9]+")?(?: data-captures="[0-9]+")?',
                  scene_version, html[start:end])
    html = html[:start] + menu + html[end:]

    if html != index.read_text():
        index.write_text(html)


if __name__ == '__main__':
    local = ROOT / 'node_modules/.bin/esbuild'
    esbuild = local if local.is_file() else shutil.which('esbuild')
    if not esbuild:
        raise SystemExit('Install three and esbuild as described in README.md')
    subprocess.run([esbuild, 'viewer.js', '--bundle', '--minify', '--outfile=assets/viewer.js'],
                   cwd=ROOT, check=True)
    update_versions()

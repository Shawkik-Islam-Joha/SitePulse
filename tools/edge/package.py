"""Build a reproducible, root-level store ZIP with no test or website files."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[2]
manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
files = ['manifest.json', 'LICENSE']
for folder, allowed in [('icons', {'.png'}), ('src', {'.css', '.html', '.js'})]:
    for path in sorted((root / folder).rglob('*')):
        if path.is_file():
            if path.is_symlink() or path.suffix not in allowed:
                raise ValueError(f'Unexpected file in release tree: {path}')
            files.append(path.relative_to(root).as_posix())
out = root / 'build' / ('SitePulse-' + manifest['version'] + '.zip')
out.parent.mkdir(exist_ok=True)
with ZipFile(out, 'w') as archive:
    for name in files:
        data = (root / name).read_bytes()
        if not name.endswith('.png'):
            data = data.replace(b'\r\n', b'\n')
        entry = ZipInfo(name)
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(out) as archive:
    assert archive.testzip() is None
    for name in [*manifest['icons'].values(), *manifest['action']['default_icon'].values(),
                 manifest['action']['default_popup'], manifest['background']['service_worker'],
                 manifest['options_page'].split('#')[0]]:
        assert name in files, name
print(out.name, len(files), 'files')

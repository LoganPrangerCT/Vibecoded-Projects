"""Bundle the static app into one directly-openable HTML snapshot."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
dist = root / 'dashboard' / 'dist'
state = root / '.runtime'


def build():
    html = (dist / 'index.html').read_text(encoding='utf-8')
    html = html.replace('<link rel="stylesheet" href="style.css">', '<style>' + (dist / 'style.css').read_text(encoding='utf-8') + '</style>')
    for filename in ['data.js', 'stats.js', 'teammates.js', 'app.js']:
        source_path = (state / filename) if (filename == 'data.js' and (state / filename).exists()) else (dist / filename)
        script = source_path.read_text(encoding='utf-8').replace('</script', '<\\/script')
        html = re.sub(r'<script src="' + re.escape(filename) + r'(?:\?[^"]*)?"></script>', lambda _: '<script>' + script + '</script>', html)
    (root / 'dashboard.html').write_text(html, encoding='utf-8')


if __name__ == '__main__':
    build()
    print('Built dashboard.html')

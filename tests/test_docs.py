"""Check local navigation in the public guides without Git, the app or network access."""
from functools import cache
from pathlib import Path
import re
import unittest
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
GUIDES = [*ROOT.glob('*.md'), *(ROOT / 'docs').rglob('*.md'),
          ROOT / 'mobile/README.md', ROOT / 'employment_agency/guides/research.md']
LINK = re.compile(r'\]\(([^\s)]+)\)|(?:src|srcset|href)="([^"]+)"')


@cache
def anchors(path):
    content = path.read_text(encoding='utf-8')
    result = set(re.findall(r'<a id="([^"]+)"', content))
    for title in re.findall(r'^#{1,6} (.+)$', content, re.MULTILINE):
        result.add(re.sub(r'[^\w -]', '', title.lower()).replace(' ', '-'))
    return result


class Documentation(unittest.TestCase):
    def test_guide_links_files_and_sections(self):
        for page in GUIDES:
            fenced = False
            for number, line in enumerate(page.read_text(encoding='utf-8').splitlines(), 1):
                if line.lstrip().startswith(('```', '~~~')):
                    fenced = not fenced
                if fenced:
                    continue
                for markdown, html in LINK.findall(line):
                    url = urlsplit(markdown or html)
                    if url.scheme or url.netloc:
                        continue
                    target = (page.parent / unquote(url.path)).resolve() if url.path else page
                    with self.subTest(page=str(page.relative_to(ROOT)), line=number, link=url.geturl()):
                        self.assertTrue(target.is_relative_to(ROOT) and target.exists())
                        if url.fragment and target.suffix == '.md':
                            self.assertIn(unquote(url.fragment), anchors(target))

    def test_readme_preserves_accessible_walkthroughs(self):
        readme = (ROOT / 'README.md').read_text(encoding='utf-8')
        for name in ('discover-review', 'mobile-review', 'application-documents'):
            with self.subTest(walkthrough=name):
                self.assertIn(f'media="(prefers-reduced-motion: reduce)" srcset="docs/media/{name}.png"', readme)
                self.assertRegex(readme, f'<img src="docs/media/{name}.gif" alt="[^"]+" width="[0-9]+"')

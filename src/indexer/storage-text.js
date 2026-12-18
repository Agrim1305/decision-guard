// Confluence storage format (XHTML) -> the plain "Key: value" lines parseDecision expects.
// Each block element (<p>, headings, <div>, <br>) becomes a line; each <li> becomes "- text".
// Pure and dependency-free so it runs in Forge and in unit tests.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-' };

const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : m;
  }
  return ENTITIES[e.toLowerCase()] ?? m;
});

export function storageToText(storage) {
  return decode(
    String(storage || '')
      .replace(/<!\[CDATA\[|\]\]>/g, '')
      .replace(/<li\b[^>]*>/gi, '\n- ')            // list item starts a "- " line
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(p|div|h[1-6]|ul|ol|li|tr|table|blockquote)\b[^>]*>/gi, '\n') // block boundaries
      .replace(/<[^>]+>/g, ''),                      // inline tags (strong, em, ac:*, ri:*) vanish
  )
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

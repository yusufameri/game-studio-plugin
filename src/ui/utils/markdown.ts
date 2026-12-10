import { Marked } from 'marked';

const escapeHtml = (raw: string): string =>
  raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const safeMarked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html(token) {
      return escapeHtml(token.raw);
    },
    link(token) {
      const href = token.href ?? '';
      const isSafe = /^https?:\/\//i.test(href) || href.startsWith('#');
      const label = this.parser.parseInline(token.tokens);
      if (!isSafe) return label;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    },
  },
});

export function renderSafeMarkdown(markdown: string): string {
  const result = safeMarked.parse(markdown);
  return typeof result === 'string' ? result : '';
}

export function countWords(markdown: string): number {
  const stripped = markdown.replace(/[#*_`>\-|[\]()]/g, ' ').trim();
  if (!stripped) return 0;
  return stripped.split(/\s+/).length;
}

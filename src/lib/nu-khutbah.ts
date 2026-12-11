// Khutbah NU Online in the reader: plain text for copying and a page for printing (or saving as PDF),
// both ending with the link to the original on NU Online.

export interface NuKhutbahBlock { kind: 'arabic' | 'latin'; text: string }
export interface NuKhutbahArticle {
  url: string; title: string; kind: string; language: string; author: string | null; publishedAt: string | null;
  sections: { title: string; blocks: NuKhutbahBlock[] }[];
}

/** The reader address of a stored khutbah: its NU Online slug in the page's hash. */
export const nuKhutbahReaderHash = (url: string) => `#/khutbah-nu-online?baca=${encodeURIComponent(url.split('/').pop() || '')}`;
export const nuKhutbahUrlFromSlug = (slug: string | null) => slug && /^[A-Za-z0-9-]+$/.test(slug) ? `https://islam.nu.or.id/khutbah/${slug}` : null;

const sourceLine = (article: NuKhutbahArticle) =>
  `Sumber: NU Online${article.author ? `, ${article.author}` : ''}${article.publishedAt ? ` (${article.publishedAt.slice(0, 10)})` : ''} — ${article.url}`;

export function nuKhutbahText(article: NuKhutbahArticle) {
  return [article.title, sourceLine(article),
    ...article.sections.map(section => `${section.title.toUpperCase()}\n\n${section.blocks.map(block => block.text).join('\n\n')}`),
    sourceLine(article)].join('\n\n');
}

const escapeHtml = (value: string) => value.replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);
export function nuKhutbahPrintHtml(article: NuKhutbahArticle) {
  const source = `<p class="source">Sumber: NU Online${article.author ? `, ${escapeHtml(article.author)}` : ''}${article.publishedAt ? ` (${escapeHtml(article.publishedAt.slice(0, 10))})` : ''} — <a href="${escapeHtml(article.url)}">${escapeHtml(article.url)}</a></p>`;
  const body = article.sections.map(section => `<h2>${escapeHtml(section.title)}</h2>${section.blocks.map(block => block.kind === 'arabic'
    ? `<p dir="rtl" lang="ar">${escapeHtml(block.text)}</p>` : `<p dir="auto" class="latin">${escapeHtml(block.text)}</p>`).join('')}`).join('');
  return `<!doctype html><html lang="id"><head><meta charset="UTF-8"><title>${escapeHtml(article.title)}</title><style>@page{margin:18mm}body{font:12pt/1.6 Calibri,Arial,sans-serif;color:#000}h1{font-size:16pt;text-align:center}h2{font-size:13pt;border-bottom:1px solid #999;break-after:avoid}p[lang=ar]{font:19pt/2 "Traditional Arabic",Amiri,"Noto Naskh Arabic",serif;text-align:justify}.latin{text-align:justify}.source{font-size:10pt}a{color:#0563c1;word-break:break-all}</style></head><body><h1>${escapeHtml(article.title)}</h1>${source}${body}${source}</body></html>`;
}

import type { DocumentStudyState } from '../../shared/types';

export function buildStudyNotesMarkdown(doc: DocumentStudyState): string {
  const lines: string[] = [];
  const title = doc.fileName.replace(/\.pdf$/i, '');
  lines.push(`# ${title} — 공부 노트`);
  lines.push('');
  lines.push(`- 총 페이지: ${doc.pageCount}쪽`);
  if (doc.bookmarkedPages && doc.bookmarkedPages.length > 0) {
    const sorted = [...doc.bookmarkedPages].sort((a, b) => a - b);
    lines.push(`- ★ 북마크한 페이지: ${sorted.map((p) => `${p}쪽`).join(', ')}`);
  }
  lines.push('');

  if (doc.documentOverview) {
    lines.push('## 문서 전체 개요');
    lines.push('');
    lines.push(doc.documentOverview.trim());
    lines.push('');
  }

  const pageNumbers = Object.keys(doc.pages)
    .map((k) => Number(k))
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => a - b);

  const studiedPages = pageNumbers.filter((p) => {
    const pd = doc.pages[p];
    return Boolean(pd?.summary || (pd?.messages && pd.messages.length > 0));
  });

  if (studiedPages.length > 0) {
    lines.push('---');
    lines.push('');
    lines.push('## 페이지별 정리 및 Q&A');
    lines.push('');

    for (const p of studiedPages) {
      const pd = doc.pages[p];
      const star = doc.bookmarkedPages?.includes(p) ? ' ★' : '';
      lines.push(`### ${p}쪽${star}`);
      lines.push('');

      if (pd.summary) {
        lines.push(pd.summary.trim());
        lines.push('');
      }

      if (pd.messages && pd.messages.length > 0) {
        lines.push('#### Q&A 기록');
        lines.push('');
        for (const msg of pd.messages) {
          if (msg.role === 'user') {
            lines.push(`> **Q:** ${msg.content.replace(/\n/g, '\n> ')}`);
            lines.push('');
          } else {
            lines.push(msg.content.trim());
            lines.push('');
          }
        }
      }
    }
  }

  return lines.join('\n').trim() + '\n';
}

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfDocumentProxy = pdfjsLib.PDFDocumentProxy;
export { pdfjsLib };

export interface PdfOutlineItem {
  title: string;
  pageNumber: number;
  level: number;
}

export async function extractOutline(pdf: PdfDocumentProxy): Promise<PdfOutlineItem[]> {
  try {
    const raw = await pdf.getOutline();
    if (!raw || raw.length === 0) return [];
    const results: PdfOutlineItem[] = [];

    const walk = async (nodes: typeof raw, level: number) => {
      for (const node of nodes) {
        let pageNumber = 1;
        try {
          let dest = node.dest;
          if (typeof dest === 'string') {
            dest = await pdf.getDestination(dest);
          }
          if (Array.isArray(dest) && dest[0]) {
            const pageIndex = await pdf.getPageIndex(dest[0]);
            pageNumber = pageIndex + 1;
          }
        } catch {
          // fallback page 1
        }
        results.push({
          title: node.title || `${pageNumber}쪽`,
          pageNumber,
          level,
        });
        if (node.items && node.items.length > 0) {
          await walk(node.items, level + 1);
        }
      }
    };

    await walk(raw, 0);
    return results;
  } catch {
    return [];
  }
}

export async function loadPdfDocument(data: Uint8Array): Promise<PdfDocumentProxy> {
  // Clone the buffer so pdfjs worker transfer does not detach the caller's Uint8Array
  const copy = new Uint8Array(data);
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  return loadingTask.promise;
}

export async function extractPageText(pdf: PdfDocumentProxy, pageNumber: number): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const textContent = await page.getTextContent();
  const lines: string[] = [];
  let currentLine = '';

  for (const item of textContent.items) {
    if ('str' in item) {
      currentLine += item.str;
      if (item.hasEOL) {
        lines.push(currentLine.trim());
        currentLine = '';
      } else {
        currentLine += ' ';
      }
    }
  }
  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return lines
    .join('\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractAllPagesText(
  pdf: PdfDocumentProxy,
  onProgress?: (done: number, total: number) => void
): Promise<string[]> {
  const total = pdf.numPages;
  const results: string[] = new Array(total).fill('');
  for (let i = 1; i <= total; i++) {
    try {
      results[i - 1] = await extractPageText(pdf, i);
    } catch {
      results[i - 1] = '';
    }
    onProgress?.(i, total);
  }
  return results;
}

/**
 * Builds a balanced full-document text sample (up to ~8,000 chars)
 * so the AI understands the whole PDF's structure & themes without wasting tokens.
 */
export function buildSampledDocumentText(pagesText: string[], maxChars = 8000): string {
  const total = pagesText.length;
  if (total === 0) return '';

  const joined = pagesText
    .map((text, idx) => `[${idx + 1}쪽]\n${text}`)
    .join('\n\n');

  if (joined.length <= maxChars) {
    return joined;
  }

  // Always include first 3 pages (title, TOC, intro), evenly sampled middle pages, and last 2 pages
  const selectedIndices = new Set<number>();
  for (let i = 0; i < Math.min(3, total); i++) selectedIndices.add(i);
  for (let i = Math.max(0, total - 2); i < total; i++) selectedIndices.add(i);

  const targetSamples = Math.min(total, 16);
  const step = Math.max(1, Math.floor(total / targetSamples));
  for (let i = 0; i < total; i += step) {
    selectedIndices.add(i);
  }

  const ordered = [...selectedIndices].sort((a, b) => a - b);
  const perPageBudget = Math.floor(maxChars / ordered.length);

  return ordered
    .map((idx) => {
      const snippet = (pagesText[idx] || '').slice(0, perPageBudget);
      return `[${idx + 1}쪽]\n${snippet}`;
    })
    .join('\n\n');
}

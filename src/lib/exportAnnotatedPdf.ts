import { degrees, PDFDocument } from 'pdf-lib';
import type { AnnotationStroke, DocumentStudyState, TextNoteAnnotation } from '../../shared/types';

function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  stroke: AnnotationStroke,
  w: number,
  h: number
) {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.globalAlpha = stroke.opacity;
  ctx.lineWidth = Math.max(stroke.tool === 'highlighter' ? 4 : 1.5, stroke.size * w);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  if (pts.length === 1) {
    const x = pts[0].x * w;
    const y = pts[0].y * h;
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
  } else {
    ctx.moveTo(pts[0].x * w, pts[0].y * h);
    for (let i = 1; i < pts.length - 1; i++) {
      const midX = ((pts[i].x + pts[i + 1].x) / 2) * w;
      const midY = ((pts[i].y + pts[i + 1].y) / 2) * h;
      ctx.quadraticCurveTo(pts[i].x * w, pts[i].y * h, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
  }
  ctx.stroke();
  ctx.restore();
}

function drawTextNote(
  ctx: CanvasRenderingContext2D,
  note: TextNoteAnnotation,
  w: number,
  h: number
) {
  if (!note.text.trim()) return;
  const fontSize = Math.max(10, Math.round(note.fontSize * w));
  const lineHeight = fontSize * 1.35;
  const x = note.x * w + 6;
  const y = note.y * h + 4;

  ctx.save();
  ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Segoe UI", sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = note.color;

  const lines = note.text.split('\n');
  lines.forEach((line, idx) => {
    const ly = y + idx * lineHeight;
    // Subtle white halo for readability over dense PDF backgrounds
    ctx.lineWidth = Math.max(2, fontSize * 0.12);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.strokeText(line, x, ly);
    ctx.fillText(line, x, ly);
  });
  ctx.restore();
}

async function renderOverlayPng(
  rawWidthPt: number,
  rawHeightPt: number,
  totalRotationDeg: number,
  strokes: AnnotationStroke[],
  textNotes: TextNoteAnnotation[]
): Promise<Uint8Array> {
  // Render at 2x resolution for crisp handwriting and Korean text
  const scale = 2;
  const rawW = Math.max(1, Math.round(rawWidthPt * scale));
  const rawH = Math.max(1, Math.round(rawHeightPt * scale));

  const canvas = document.createElement('canvas');
  canvas.width = rawW;
  canvas.height = rawH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create overlay canvas context');

  const rot = ((totalRotationDeg % 360) + 360) % 360;
  let visW = rawW;
  let visH = rawH;

  ctx.save();
  if (rot === 90) {
    visW = rawH;
    visH = rawW;
    ctx.translate(0, rawH);
    ctx.rotate(-Math.PI / 2);
  } else if (rot === 180) {
    ctx.translate(rawW, rawH);
    ctx.rotate(Math.PI);
  } else if (rot === 270) {
    visW = rawH;
    visH = rawW;
    ctx.translate(rawW, 0);
    ctx.rotate(Math.PI / 2);
  }

  // Highlighters first, then pen strokes, then text notes (in visual viewport coordinates)
  for (const s of strokes.filter((item) => item.tool === 'highlighter')) {
    drawSmoothStroke(ctx, s, visW, visH);
  }
  for (const s of strokes.filter((item) => item.tool === 'pen')) {
    drawSmoothStroke(ctx, s, visW, visH);
  }
  for (const note of textNotes) {
    drawTextNote(ctx, note, visW, visH);
  }
  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Composites highlighter strokes, pen drawings, text notes, and per-page rotations
 * onto the original PDF bytes while preserving all original vector text and searchability.
 */
export async function buildAnnotatedPdfBytes(
  originalPdfBytes: Uint8Array,
  docState: DocumentStudyState
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalPdfBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();

  for (let i = 0; i < pages.length; i++) {
    const pageNumber = i + 1;
    const pageData = docState.pages[pageNumber];
    if (!pageData) continue;

    const page = pages[i];

    const intrinsicAngle = page.getRotation().angle;
    const addedRotation = pageData.rotation ?? 0;
    const totalRotation = (((intrinsicAngle + addedRotation) % 360) + 360) % 360;

    // Apply per-page rotation if user rotated this page
    if (addedRotation % 360 !== 0) {
      page.setRotation(degrees(totalRotation));
    }

    const strokes = pageData.annotations ?? [];
    const textNotes = (pageData.textNotes ?? []).filter((n) => n.text.trim().length > 0);
    if (strokes.length === 0 && textNotes.length === 0) continue;

    const { width, height } = page.getSize();
    const pngBytes = await renderOverlayPng(width, height, totalRotation, strokes, textNotes);
    const pngImage = await pdfDoc.embedPng(pngBytes);

    page.drawImage(pngImage, {
      x: 0,
      y: 0,
      width,
      height,
    });
  }

  return pdfDoc.save();
}

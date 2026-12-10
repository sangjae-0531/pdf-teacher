import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Crop,
  Eraser,
  FileText,
  FolderOpen,
  Highlighter,
  Languages,
  ListTree,
  Maximize2,
  MessageSquareQuote,
  MousePointer2,
  PenTool,
  RotateCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AnnotationStroke, RecentDocument, TextNoteAnnotation } from '../../shared/types';
import { pdfjsLib, type PdfDocumentProxy, type PdfOutlineItem } from '../lib/pdf';
import { AnnotationLayer, type AnnotationTool } from './AnnotationLayer';
import { TextNoteLayer } from './TextNoteLayer';

const HIGHLIGHTER_COLORS = [
  { name: '노랑', value: '#fde047' },
  { name: '연두', value: '#86efac' },
  { name: '하늘', value: '#7dd3fc' },
  { name: '핑크', value: '#f9a8d4' },
];

const PEN_COLORS = [
  { name: '검정', value: '#18181b' },
  { name: '빨강', value: '#ef4444' },
  { name: '파랑', value: '#2563eb' },
  { name: '초록', value: '#16a34a' },
];

const HIGHLIGHTER_SIZES = [
  { label: '얇게', value: 0.015 },
  { label: '보통', value: 0.024 },
  { label: '굵게', value: 0.036 },
];

const PEN_SIZES = [
  { label: '얇게', value: 0.0022 },
  { label: '보통', value: 0.004 },
  { label: '굵게', value: 0.007 },
];

const TEXT_SIZES = [
  { label: '작게', value: 0.015 },
  { label: '보통', value: 0.021 },
  { label: '크게', value: 0.029 },
];

interface PdfViewerProps {
  pdf: PdfDocumentProxy | null;
  fileName: string | null;
  pageNumber: number;
  pageCount: number;
  pagesText: string[];
  outline: PdfOutlineItem[];
  bookmarkedPages: number[];
  annotations: AnnotationStroke[];
  textNotes: TextNoteAnnotation[];
  rotation: number;
  recentDocs: RecentDocument[];
  captureRef?: React.MutableRefObject<(() => string | null) | null>;
  onPageChange: (page: number) => void;
  onRotatePage: () => void;
  onToggleBookmark: (page: number) => void;
  onAddAnnotation: (stroke: AnnotationStroke) => void;
  onEraseAnnotation: (strokeId: string) => void;
  onUndoAnnotation: () => void;
  onClearAnnotations: () => void;
  onAddTextNote: (note: TextNoteAnnotation) => void;
  onUpdateTextNote: (id: string, patch: Partial<TextNoteAnnotation>) => void;
  onDeleteTextNote: (id: string) => void;
  onAskSelection: (prompt: string) => void;
  onQuoteSelection: (quotedText: string) => void;
  onSnipCaptured: (dataUrl: string, fileName: string) => void;
  onOpenDialog: () => void;
  onOpenRecent: (filePath: string) => void;
  onDropFiles: (files: FileList | File[]) => void;
}

interface SelectionPopup {
  text: string;
  x: number;
  y: number;
}

interface SnipRect {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({
  pdf,
  fileName,
  pageNumber,
  pageCount,
  pagesText,
  outline,
  bookmarkedPages,
  annotations,
  textNotes,
  rotation,
  recentDocs,
  captureRef,
  onPageChange,
  onRotatePage,
  onToggleBookmark,
  onAddAnnotation,
  onEraseAnnotation,
  onUndoAnnotation,
  onClearAnnotations,
  onAddTextNote,
  onUpdateTextNote,
  onDeleteTextNote,
  onAskSelection,
  onQuoteSelection,
  onSnipCaptured,
  onOpenDialog,
  onOpenRecent,
  onDropFiles,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const pageWrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [scale, setScale] = useState<number>(1.2);
  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [pageInput, setPageInput] = useState<string>(String(pageNumber));
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [containerWidth, setContainerWidth] = useState<number>(800);
  const effectiveScaleRef = useRef<number>(1.2);

  // Selection popup
  const [selectionPopup, setSelectionPopup] = useState<SelectionPopup | null>(null);

  // Region snip capture mode
  const [snipMode, setSnipMode] = useState<boolean>(false);
  const [snipRect, setSnipRect] = useState<SnipRect | null>(null);

  // Annotation / Drawing toolbar state
  const [drawBarOpen, setDrawBarOpen] = useState<boolean>(false);
  const [drawTool, setDrawTool] = useState<AnnotationTool>('select');
  const [highlighterColor, setHighlighterColor] = useState<string>(HIGHLIGHTER_COLORS[0].value);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[1].value);
  const [highlighterSize, setHighlighterSize] = useState<number>(HIGHLIGHTER_SIZES[1].value);
  const [penSize, setPenSize] = useState<number>(PEN_SIZES[1].value);
  const [textColor, setTextColor] = useState<string>(PEN_COLORS[0].value);
  const [textSize, setTextSize] = useState<number>(TEXT_SIZES[1].value);
  const [canvasCssSize, setCanvasCssSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Search bar (Cmd+F)
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Outline / Bookmarks dropdown
  const [navMenuOpen, setNavMenuOpen] = useState<'outline' | 'bookmarks' | null>(null);

  const isBookmarked = bookmarkedPages.includes(pageNumber);

  useEffect(() => {
    setPageInput(String(pageNumber));
    setSelectionPopup(null);
  }, [pageNumber]);

  // Expose full-page canvas capture
  useEffect(() => {
    if (!captureRef) return;
    captureRef.current = () => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
      return canvas.toDataURL('image/png');
    };
    return () => {
      captureRef.current = null;
    };
  }, [captureRef, pdf]);

  // Track container width for auto fit-width rendering (ignore small scrollbar width jitter)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setContainerWidth(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextWidth = Math.round(entry.contentRect.width);
        setContainerWidth((prev) => (Math.abs(nextWidth - prev) >= 14 ? nextWidth : prev));
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pdf]);

  // Render current PDF page onto high-DPI canvas + transparent TextLayer
  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;

    const render = async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }

        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const effectiveRotation = (page.rotate + rotation) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: effectiveRotation });
        let effectiveScale = scale;
        if (fitWidth && containerWidth > 120) {
          effectiveScale = Math.max(0.5, Math.min(2.6, (containerWidth - 48) / baseViewport.width));
        }
        effectiveScaleRef.current = effectiveScale;

        const dpr = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: effectiveScale, rotation: effectiveRotation });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const cssWidth = Math.floor(viewport.width);
        const cssHeight = Math.floor(viewport.height);

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
        setCanvasCssSize({ width: cssWidth, height: cssHeight });

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
        renderTaskRef.current = null;

        if (cancelled) return;

        // Render transparent TextLayer for native text selection
        const textDiv = textLayerRef.current;
        if (textDiv) {
          textDiv.innerHTML = '';
          textDiv.style.width = `${cssWidth}px`;
          textDiv.style.height = `${cssHeight}px`;
          textDiv.style.setProperty('--scale-factor', String(effectiveScale));
          textDiv.style.setProperty('--total-scale-factor', String(effectiveScale));

          const textContent = await page.getTextContent();
          if (cancelled) return;
          const textLayer = new pdfjsLib.TextLayer({
            textContentSource: textContent,
            container: textDiv,
            viewport,
          });
          await textLayer.render();
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'RenderingCancelledException') {
          console.error('PDF render error:', err);
        }
      }
    };

    render();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [pdf, pageNumber, scale, fitWidth, rotation, containerWidth]);

  // Trackpad pinch-to-zoom (Ctrl+wheel in Chromium/Electron)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !pdf) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();

      const factor = Math.exp(-e.deltaY * 0.01);
      const current = effectiveScaleRef.current;
      const next = Math.max(0.4, Math.min(3.5, Number((current * factor).toFixed(3))));
      effectiveScaleRef.current = next;
      setFitWidth(false);
      setScale(next);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [pdf]);

  // Keyboard shortcuts: Cmd+F search, Cmd +/-/0 zoom, Arrows page nav, Esc cancel snip/search
  useEffect(() => {
    if (!pdf) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 30);
        return;
      }
      if (e.key === 'Escape') {
        if (snipMode) {
          setSnipMode(false);
          setSnipRect(null);
          return;
        }
        if (drawTool !== 'select') {
          setDrawTool('select');
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          return;
        }
        if (navMenuOpen) {
          setNavMenuOpen(null);
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (annotations.length > 0) {
          e.preventDefault();
          onUndoAnnotation();
          return;
        }
      }

      if (e.metaKey || e.ctrlKey) {
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          const next = Math.min(3.5, Number((effectiveScaleRef.current + 0.15).toFixed(2)));
          effectiveScaleRef.current = next;
          setFitWidth(false);
          setScale(next);
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          const next = Math.max(0.4, Number((effectiveScaleRef.current - 0.15).toFixed(2)));
          effectiveScaleRef.current = next;
          setFitWidth(false);
          setScale(next);
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          setFitWidth(true);
          return;
        }
      }

      if (e.key === 'ArrowRight' && pageNumber < pageCount) {
        e.preventDefault();
        onPageChange(pageNumber + 1);
      } else if (e.key === 'ArrowLeft' && pageNumber > 1) {
        e.preventDefault();
        onPageChange(pageNumber - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pdf,
    pageNumber,
    pageCount,
    onPageChange,
    snipMode,
    drawTool,
    searchOpen,
    navMenuOpen,
    annotations.length,
    onUndoAnnotation,
  ]);

  // Compute PDF search matches across all extracted pages
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || pagesText.length === 0) return [];
    const hits: { page: number; snippet: string }[] = [];
    for (let i = 0; i < pagesText.length; i++) {
      const raw = pagesText[i] || '';
      const idx = raw.toLowerCase().indexOf(q);
      if (idx !== -1) {
        const start = Math.max(0, idx - 24);
        const end = Math.min(raw.length, idx + q.length + 48);
        const snippet =
          (start > 0 ? '…' : '') +
          raw.slice(start, end).replace(/\s+/g, ' ').trim() +
          (end < raw.length ? '…' : '');
        hits.push({ page: i + 1, snippet });
      }
    }
    return hits;
  }, [searchQuery, pagesText]);

  const handleTextMouseUp = () => {
    if (snipMode) return;
    const sel = window.getSelection();
    const selectedText = sel?.toString().trim() || '';
    if (!selectedText || !sel || sel.rangeCount === 0 || !containerRef.current) {
      setSelectionPopup(null);
      return;
    }

    const range = sel.getRangeAt(0);
    if (
      textLayerRef.current &&
      !textLayerRef.current.contains(range.commonAncestorContainer)
    ) {
      setSelectionPopup(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const containerRect = containerRef.current.getBoundingClientRect();
    const x = Math.max(
      120,
      Math.min(containerRect.width - 120, rect.left - containerRect.left + rect.width / 2)
    );
    const y = Math.max(12, rect.top - containerRect.top - 44);

    setSelectionPopup({ text: selectedText, x, y });
  };

  // Region snip handlers
  const handleSnipMouseDown = (e: React.MouseEvent) => {
    if (!snipMode || !pageWrapperRef.current) return;
    const rect = pageWrapperRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setSnipRect({ startX: x, startY: y, endX: x, endY: y });
  };

  const handleSnipMouseMove = (e: React.MouseEvent) => {
    if (!snipMode || !snipRect || !pageWrapperRef.current) return;
    const rect = pageWrapperRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setSnipRect((prev) => (prev ? { ...prev, endX: x, endY: y } : null));
  };

  const handleSnipMouseUp = () => {
    if (!snipMode || !snipRect || !canvasRef.current || !pageWrapperRef.current) return;
    const x = Math.min(snipRect.startX, snipRect.endX);
    const y = Math.min(snipRect.startY, snipRect.endY);
    const w = Math.abs(snipRect.endX - snipRect.startX);
    const h = Math.abs(snipRect.endY - snipRect.startY);

    setSnipRect(null);
    setSnipMode(false);

    if (w < 16 || h < 16) return;

    const srcCanvas = canvasRef.current;
    const cssRect = pageWrapperRef.current.getBoundingClientRect();
    const ratioX = srcCanvas.width / cssRect.width;
    const ratioY = srcCanvas.height / cssRect.height;

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = Math.round(w * ratioX);
    cropCanvas.height = Math.round(h * ratioY);
    const ctx = cropCanvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(
      srcCanvas,
      Math.round(x * ratioX),
      Math.round(y * ratioY),
      cropCanvas.width,
      cropCanvas.height,
      0,
      0,
      cropCanvas.width,
      cropCanvas.height
    );

    const dataUrl = cropCanvas.toDataURL('image/png');
    onSnipCaptured(dataUrl, `page-${pageNumber}-snip.png`);
  };

  const handlePageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= pageCount) {
      onPageChange(parsed);
    } else {
      setPageInput(String(pageNumber));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files?.length) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  if (!pdf) {
    return (
      <div
        className={`h-full flex flex-col items-center justify-center p-8 bg-[#161513] transition-colors ${
          isDraggingOver ? 'bg-[#d49b54]/[0.06] ring-1 ring-inset ring-[#d49b54]/60' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={handleDrop}
      >
        <div className="max-w-md w-full text-center space-y-6">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#1c1a18] border border-[#efe9de]/[0.08] flex items-center justify-center text-[#d49b54]">
            <FileText className="w-6 h-6" strokeWidth={1.6} />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold text-[#efe9de] tracking-[-0.01em]">PDF Teacher</h1>
            <p className="text-[13px] text-[#aaa398] leading-relaxed">
              PDF를 열면 전체 맥락을 파악한 뒤,
              <br />
              보고 있는 페이지마다 핵심을 정리하고 질문에 답해 드립니다.
            </p>
          </div>

          <button
            onClick={onOpenDialog}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#efe9de] hover:bg-white text-[#161513] text-[13px] font-medium transition-colors cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" strokeWidth={1.7} />
            PDF 파일 열기
          </button>

          <p className="text-xs text-[#7c766d]">또는 이 영역으로 PDF 파일을 끌어다 놓으세요</p>

          {recentDocs.length > 0 && (
            <div className="pt-5 text-left border-t border-[#efe9de]/[0.08]">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#8a847a] mb-2.5">
                <Clock className="w-3.5 h-3.5" strokeWidth={1.6} />
                최근 공부한 문서
              </div>
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {recentDocs.map((doc) => (
                  <button
                    key={doc.docId}
                    onClick={() => onOpenRecent(doc.filePath)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[#1c1a18] hover:bg-[#262421] border border-[#efe9de]/[0.08] text-left transition-colors cursor-pointer group"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="text-[13px] text-[#efe9de] truncate">
                        {doc.fileName}
                      </div>
                      <div className="text-[11px] text-[#7c766d] truncate">{doc.filePath}</div>
                    </div>
                    <span className="shrink-0 text-[11px] font-mono text-[#8a847a] bg-[#262421] px-2 py-0.5 rounded tabular-nums">
                      {doc.lastPage}/{doc.pageCount}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="h-full flex flex-col bg-[#161513] relative"
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={handleDrop}
    >
      {isDraggingOver && (
        <div className="pointer-events-none absolute inset-0 z-40 bg-[#12110f]/80 backdrop-blur-[2px] border-2 border-dashed border-[#d49b54]/70 flex items-center justify-center">
          <div className="px-5 py-3 rounded-xl bg-[#1c1a18] border border-[#d49b54]/50 shadow-2xl text-[13px] font-medium text-[#efe9de] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#d49b54]" strokeWidth={1.6} />
            PDF 파일을 놓으면 바로 추가하고 엽니다
          </div>
        </div>
      )}
      {/* PDF Controls Toolbar */}
      <div className="h-10 shrink-0 px-3 border-b border-[#efe9de]/[0.08] bg-[#12110f] flex items-center justify-between gap-2 relative z-20">
        {/* Left: Open + Outline + Bookmarks */}
        <div className="flex items-center gap-1 min-w-0">
          <button
            onClick={onOpenDialog}
            className="h-7 flex items-center gap-1.5 px-2.5 rounded-md bg-[#1c1a18] hover:bg-[#262421] border border-[#efe9de]/[0.08] text-xs text-[#efe9de] transition-colors cursor-pointer shrink-0"
            title="다른 PDF 열기"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
            <span className="hidden xl:inline">열기</span>
          </button>

          <button
            onClick={() => setNavMenuOpen(navMenuOpen === 'outline' ? null : 'outline')}
            className={`h-7 w-7 inline-flex items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 ${
              navMenuOpen === 'outline'
                ? 'bg-[#262421] text-[#efe9de]'
                : 'hover:bg-[#1c1a18] text-[#8a847a] hover:text-[#efe9de]'
            }`}
            title="PDF 목차"
          >
            <ListTree className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>

          <button
            onClick={() => onToggleBookmark(pageNumber)}
            className={`h-7 w-7 inline-flex items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 ${
              isBookmarked
                ? 'text-[#d49b54] bg-[#d49b54]/15 hover:bg-[#d49b54]/20'
                : 'hover:bg-[#1c1a18] text-[#8a847a] hover:text-[#d49b54]'
            }`}
            title={isBookmarked ? '현재 페이지 북마크 해제' : '현재 페이지 북마크'}
          >
            <Star className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-[#d49b54]' : ''}`} strokeWidth={1.6} />
          </button>

          {bookmarkedPages.length > 0 && (
            <button
              onClick={() => setNavMenuOpen(navMenuOpen === 'bookmarks' ? null : 'bookmarks')}
              className={`px-1.5 py-0.5 rounded-md text-[11px] transition-colors cursor-pointer shrink-0 ${
                navMenuOpen === 'bookmarks'
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'bg-zinc-800/80 text-amber-300/90 hover:bg-zinc-800'
              }`}
              title="북마크한 페이지 목록"
            >
              ★ {bookmarkedPages.length}
            </button>
          )}
        </div>

        {/* Center: Page Navigation */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => pageNumber > 1 && onPageChange(pageNumber - 1)}
            disabled={pageNumber <= 1}
            className="p-1 rounded-md hover:bg-zinc-800 disabled:opacity-35 text-zinc-300 cursor-pointer disabled:cursor-default"
            title="이전 페이지 (←)"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <form onSubmit={handlePageSubmit} className="flex items-center gap-1 text-xs text-zinc-400">
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={handlePageSubmit}
              className="w-10 text-center bg-zinc-800 border border-zinc-700 rounded-md py-0.5 text-zinc-100 focus:outline-none focus:border-indigo-500"
            />
            <span>/ {pageCount}</span>
          </form>

          <button
            onClick={() => pageNumber < pageCount && onPageChange(pageNumber + 1)}
            disabled={pageNumber >= pageCount}
            className="p-1 rounded-md hover:bg-zinc-800 disabled:opacity-35 text-zinc-300 cursor-pointer disabled:cursor-default"
            title="다음 페이지 (→)"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Search + Region Snip + Zoom */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              setSearchOpen((v) => !v);
              if (!searchOpen) setTimeout(() => searchInputRef.current?.focus(), 30);
            }}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              searchOpen
                ? 'bg-zinc-700 text-white'
                : 'hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100'
            }`}
            title="PDF 내 텍스트 검색 (⌘F)"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => {
              const nextOpen = !drawBarOpen;
              setDrawBarOpen(nextOpen);
              if (nextOpen && drawTool === 'select') {
                setDrawTool('highlighter');
                setSnipMode(false);
                setSelectionPopup(null);
              } else if (!nextOpen) {
                setDrawTool('select');
              }
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs transition-colors cursor-pointer ${
              drawBarOpen || drawTool !== 'select'
                ? 'bg-[#1c2640] border border-slate-600/70 text-zinc-100'
                : 'hover:bg-zinc-800 text-zinc-300'
            }`}
            title="형광펜 · 필기 도구 모음 열기/닫기"
          >
            <Highlighter className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden lg:inline">필기</span>
          </button>

          <button
            onClick={() => {
              const nextSnip = !snipMode;
              setSnipMode(nextSnip);
              if (nextSnip) setDrawTool('select');
              setSnipRect(null);
              setSelectionPopup(null);
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs transition-colors cursor-pointer ${
              snipMode
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'hover:bg-zinc-800 text-zinc-300'
            }`}
            title="PDF 일부 영역을 드래그해 캡처해서 채팅창에 첨부"
          >
            <Crop className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{snipMode ? '드래그 중' : '영역 캡처'}</span>
          </button>

          <button
            onClick={onRotatePage}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              rotation !== 0
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                : 'hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100'
            }`}
            title={`이 페이지(${pageNumber}쪽)만 90° 회전 (현재 ${rotation}°)`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-zinc-800 mx-0.5" />

          <button
            onClick={() => {
              const next = Math.max(0.4, Number((effectiveScaleRef.current - 0.15).toFixed(2)));
              effectiveScaleRef.current = next;
              setFitWidth(false);
              setScale(next);
            }}
            className="p-1 rounded-md hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            title="축소 (⌘-)"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setFitWidth(true)}
            className={`px-2 py-0.5 rounded-md text-xs cursor-pointer transition-colors ${
              fitWidth
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                : 'hover:bg-zinc-800 text-zinc-400'
            }`}
            title="폭에 맞추기 (⌘0)"
          >
            <span className="inline-flex items-center gap-1">
              <Maximize2 className="w-3 h-3" />
              {fitWidth ? '맞춤' : `${Math.round(scale * 100)}%`}
            </span>
          </button>
          <button
            onClick={() => {
              const next = Math.min(3.5, Number((effectiveScaleRef.current + 0.15).toFixed(2)));
              effectiveScaleRef.current = next;
              setFitWidth(false);
              setScale(next);
            }}
            className="p-1 rounded-md hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            title="확대 (⌘+)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Outline / Bookmarks Popover */}
        {navMenuOpen && (
          <div className="absolute left-3 top-12 w-72 max-h-80 overflow-y-auto rounded-xl bg-zinc-900 border border-zinc-700/90 shadow-2xl p-2 z-30">
            <div className="flex items-center justify-between px-2 py-1 mb-1 border-b border-zinc-800">
              <span className="text-xs font-semibold text-zinc-200">
                {navMenuOpen === 'outline' ? 'PDF 목차 (Outline)' : '북마크한 페이지'}
              </span>
              <button
                onClick={() => setNavMenuOpen(null)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {navMenuOpen === 'outline' ? (
              outline.length === 0 ? (
                <div className="px-2 py-4 text-center text-xs text-zinc-500">
                  이 PDF에는 내장 목차가 없습니다.
                </div>
              ) : (
                <div className="space-y-0.5">
                  {outline.map((item, idx) => (
                    <button
                      key={`${item.title}-${idx}`}
                      onClick={() => {
                        onPageChange(item.pageNumber);
                        setNavMenuOpen(null);
                      }}
                      style={{ paddingLeft: `${8 + Math.min(item.level, 3) * 12}px` }}
                      className="w-full flex items-center justify-between gap-2 pr-2 py-1.5 rounded-lg hover:bg-zinc-800 text-left text-xs text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <span className="truncate">{item.title}</span>
                      <span className="text-[10px] text-zinc-500 shrink-0">{item.pageNumber}쪽</span>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <div className="space-y-0.5">
                {[...bookmarkedPages]
                  .sort((a, b) => a - b)
                  .map((p) => (
                    <button
                      key={p}
                      onClick={() => {
                        onPageChange(p);
                        setNavMenuOpen(null);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-left text-xs text-zinc-200 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                        {p}쪽
                      </span>
                      <span className="text-[10px] text-zinc-500 truncate max-w-[160px]">
                        {(pagesText[p - 1] || '').split('\n')[0]?.slice(0, 30) || ''}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* In-PDF Search Bar (Cmd+F) */}
      {searchOpen && (
        <div className="shrink-0 px-3 py-2 border-b border-zinc-800 bg-zinc-900/95 space-y-2 z-20">
          <div className="flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchMatches.length > 0) {
                  const nextHit =
                    searchMatches.find((m) => m.page > pageNumber) ?? searchMatches[0];
                  onPageChange(nextHit.page);
                }
              }}
              placeholder="PDF 전체에서 키워드 검색... (Enter로 다음 결과 이동)"
              className="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
            />
            <span className="text-[11px] text-zinc-400 shrink-0">
              {searchQuery.trim() ? `${searchMatches.length}개 페이지` : ''}
            </span>
            <button
              onClick={() => setSearchOpen(false)}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {searchQuery.trim() && searchMatches.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
              {searchMatches.slice(0, 30).map((hit) => (
                <button
                  key={hit.page}
                  onClick={() => onPageChange(hit.page)}
                  className={`w-full flex items-center gap-2 px-2.5 py-1 rounded-md text-left text-xs cursor-pointer transition-colors ${
                    hit.page === pageNumber
                      ? 'bg-indigo-500/20 text-indigo-200'
                      : 'hover:bg-zinc-800 text-zinc-300'
                  }`}
                >
                  <span className="shrink-0 font-semibold text-indigo-300 w-10">
                    {hit.page}쪽
                  </span>
                  <span className="truncate text-zinc-400">{hit.snippet}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Annotation / Highlighter Toolbar */}
      {drawBarOpen && (
        <div className="shrink-0 px-3 py-1.5 border-b border-zinc-800 bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2 z-20">
          {/* Tools */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setDrawTool('select')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs cursor-pointer transition-colors ${
                drawTool === 'select'
                  ? 'bg-zinc-700 text-white'
                  : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
              title="텍스트 선택 / 읽기 모드 (Esc)"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>선택</span>
            </button>

            <button
              onClick={() => {
                setDrawTool('highlighter');
                setSnipMode(false);
                setSelectionPopup(null);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs cursor-pointer transition-colors ${
                drawTool === 'highlighter'
                  ? 'bg-[#1c2640] border border-slate-600/70 text-amber-200'
                  : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
              title="형광펜"
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span>형광펜</span>
            </button>

            <button
              onClick={() => {
                setDrawTool('pen');
                setSnipMode(false);
                setSelectionPopup(null);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs cursor-pointer transition-colors ${
                drawTool === 'pen'
                  ? 'bg-[#1c2640] border border-slate-600/70 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
              title="펜 필기"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>펜</span>
            </button>

            <button
              onClick={() => {
                setDrawTool('text');
                setSnipMode(false);
                setSelectionPopup(null);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs cursor-pointer transition-colors ${
                drawTool === 'text'
                  ? 'bg-[#1c2640] border border-slate-600/70 text-sky-200'
                  : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
              title="텍스트 메모 (PDF 위 원하는 곳을 클릭해 입력)"
            >
              <Type className="w-3.5 h-3.5" />
              <span>텍스트</span>
            </button>

            <button
              onClick={() => {
                setDrawTool('eraser');
                setSnipMode(false);
                setSelectionPopup(null);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs cursor-pointer transition-colors ${
                drawTool === 'eraser'
                  ? 'bg-[#1c2640] border border-slate-600/70 text-rose-200'
                  : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
              title="지우개 (획이나 텍스트 메모 클릭/드래그로 지우기)"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>지우개</span>
            </button>
          </div>

          {/* Color & Thickness / Font Size */}
          {(drawTool === 'highlighter' || drawTool === 'pen' || drawTool === 'text') && (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                {(drawTool === 'highlighter' ? HIGHLIGHTER_COLORS : PEN_COLORS).map((c) => {
                  const active =
                    drawTool === 'highlighter'
                      ? highlighterColor === c.value
                      : drawTool === 'pen'
                        ? penColor === c.value
                        : textColor === c.value;
                  return (
                    <button
                      key={c.value}
                      onClick={() => {
                        if (drawTool === 'highlighter') setHighlighterColor(c.value);
                        else if (drawTool === 'pen') setPenColor(c.value);
                        else setTextColor(c.value);
                      }}
                      style={{ backgroundColor: c.value }}
                      className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                        active
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900 scale-110'
                          : 'border border-zinc-600 hover:scale-110'
                      }`}
                      title={c.name}
                    />
                  );
                })}
              </div>

              <div className="w-px h-4 bg-zinc-800" />

              <div className="flex items-center gap-0.5 bg-zinc-950 rounded-md p-0.5 border border-zinc-800">
                {(drawTool === 'highlighter'
                  ? HIGHLIGHTER_SIZES
                  : drawTool === 'pen'
                    ? PEN_SIZES
                    : TEXT_SIZES
                ).map((sz) => {
                  const active =
                    drawTool === 'highlighter'
                      ? highlighterSize === sz.value
                      : drawTool === 'pen'
                        ? penSize === sz.value
                        : textSize === sz.value;
                  return (
                    <button
                      key={sz.label}
                      onClick={() => {
                        if (drawTool === 'highlighter') setHighlighterSize(sz.value);
                        else if (drawTool === 'pen') setPenSize(sz.value);
                        else setTextSize(sz.value);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                        active ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {sz.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Undo & Clear */}
          <div className="flex items-center gap-1">
            <button
              onClick={onUndoAnnotation}
              disabled={annotations.length === 0}
              className="p-1 rounded-md hover:bg-zinc-800 disabled:opacity-35 text-zinc-300 cursor-pointer disabled:cursor-default"
              title="획 실행 취소 (⌘Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onClearAnnotations}
              disabled={annotations.length === 0 && textNotes.length === 0}
              className="p-1 rounded-md hover:bg-zinc-800 disabled:opacity-35 text-zinc-400 hover:text-rose-300 cursor-pointer disabled:cursor-default"
              title="이 페이지 필기·메모 모두 지우기"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setDrawBarOpen(false);
                setDrawTool('select');
              }}
              className="p-1 rounded-md hover:bg-zinc-800 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              title="필기 도구 모음 닫기"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Snip Mode Banner */}
      {snipMode && (
        <div className="shrink-0 px-3 py-1.5 bg-indigo-950/70 border-b border-indigo-500/40 flex items-center justify-between text-xs text-indigo-200">
          <span>그래프나 수식 영역을 마우스로 드래그하면 바로 채팅창에 첨부됩니다.</span>
          <button
            onClick={() => {
              setSnipMode(false);
              setSnipRect(null);
            }}
            className="text-indigo-300 hover:text-white underline cursor-pointer"
          >
            취소 (Esc)
          </button>
        </div>
      )}

      {/* Canvas Scroll Area — centered when smaller, full-edge scrollable when zoomed in */}
      <div
        ref={containerRef}
        onMouseUp={handleTextMouseUp}
        onScroll={() => setSelectionPopup(null)}
        style={{ scrollbarGutter: 'stable' }}
        className={`flex-1 overflow-auto bg-zinc-950 relative ${
          isDraggingOver ? 'ring-2 ring-inset ring-indigo-500/60' : ''
        }`}
      >
        {/* Floating Text Selection Popup */}
        {selectionPopup && !snipMode && (
          <div
            style={{ left: `${selectionPopup.x}px`, top: `${selectionPopup.y}px` }}
            className="absolute -translate-x-1/2 z-30 flex items-center gap-1 px-1.5 py-1 rounded-xl bg-zinc-900/95 border border-zinc-700 shadow-2xl backdrop-blur-md"
            onMouseDown={(e) => e.preventDefault()}
          >
            <button
              onClick={() => {
                onAskSelection(
                  `현재 페이지에서 선택한 아래 부분을 쉽게 설명해줘:\n\n> "${selectionPopup.text}"`
                );
                setSelectionPopup(null);
                window.getSelection()?.removeAllRanges();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-zinc-800 text-xs text-zinc-100 cursor-pointer"
            >
              <Sparkles className="w-3 h-3 text-indigo-400" />
              설명해줘
            </button>
            <button
              onClick={() => {
                onAskSelection(
                  `현재 페이지 맥락에 맞게 아래 부분을 자연스러운 한국어로 번역하고 핵심 용어를 풀어줘:\n\n> "${selectionPopup.text}"`
                );
                setSelectionPopup(null);
                window.getSelection()?.removeAllRanges();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-zinc-800 text-xs text-zinc-100 cursor-pointer"
            >
              <Languages className="w-3 h-3 text-emerald-400" />
              번역
            </button>
            <button
              onClick={() => {
                onQuoteSelection(`"${selectionPopup.text}"\n\n`);
                setSelectionPopup(null);
                window.getSelection()?.removeAllRanges();
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
            >
              <MessageSquareQuote className="w-3 h-3 text-zinc-400" />
              인용
            </button>
          </div>
        )}

        <div className="min-w-full min-h-full w-fit flex items-center justify-center p-6">
          <div
            ref={pageWrapperRef}
            onMouseDown={handleSnipMouseDown}
            onMouseMove={handleSnipMouseMove}
            onMouseUp={handleSnipMouseUp}
            className={`relative shrink-0 ${snipMode ? 'cursor-crosshair select-none' : ''}`}
          >
            <canvas
              ref={canvasRef}
              className="rounded-md shadow-2xl shadow-black/70 bg-white block"
            />
            <div
              ref={textLayerRef}
              className={`pdf-text-layer ${snipMode || drawTool !== 'select' ? 'pointer-events-none' : ''}`}
            />

            {/* Vector Highlighter & Pen Annotation Overlay */}
            <AnnotationLayer
              strokes={annotations}
              tool={snipMode ? 'select' : drawTool}
              color={drawTool === 'highlighter' ? highlighterColor : penColor}
              size={drawTool === 'highlighter' ? highlighterSize : penSize}
              width={canvasCssSize.width}
              height={canvasCssSize.height}
              onAddStroke={onAddAnnotation}
              onEraseStroke={onEraseAnnotation}
            />

            {/* Text Note Annotation Overlay */}
            <TextNoteLayer
              notes={textNotes}
              tool={snipMode ? 'select' : drawTool}
              color={textColor}
              fontSize={textSize}
              width={canvasCssSize.width}
              height={canvasCssSize.height}
              onAddNote={onAddTextNote}
              onUpdateNote={onUpdateTextNote}
              onDeleteNote={onDeleteTextNote}
            />

            {/* Snip Selection Rectangle */}
            {snipMode && snipRect && (
              <div
                style={{
                  left: `${Math.min(snipRect.startX, snipRect.endX)}px`,
                  top: `${Math.min(snipRect.startY, snipRect.endY)}px`,
                  width: `${Math.abs(snipRect.endX - snipRect.startX)}px`,
                  height: `${Math.abs(snipRect.endY - snipRect.startY)}px`,
                }}
                className="absolute z-20 border-2 border-indigo-400 bg-indigo-500/20 pointer-events-none"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

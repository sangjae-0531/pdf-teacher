import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FileDown,
  GraduationCap,
  ImagePlus,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  Search,
  Send,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatImageAttachment, ChatMessage, PageStudyData } from '../../shared/types';
import { MarkdownContent } from './MarkdownContent';

interface TutorPanelProps {
  hasDocument: boolean;
  pageNumber: number;
  pageCount: number;
  allPages: Record<number, PageStudyData>;
  extractProgress: { done: number; total: number } | null;
  documentOverview: string | null;
  overviewLoading: boolean;
  overviewError: string | null;
  pageData: PageStudyData;
  summaryLoading: boolean;
  summaryStreamText: string;
  summaryError: string | null;
  chatLoading: boolean;
  chatStreamText: string;
  chatError: string | null;
  activeModelLabel: string;
  externalDraft: { id: number; text?: string; image?: ChatImageAttachment } | null;
  exportingPdf: boolean;
  onCaptureCurrentPage: () => string | null;
  onJumpToPage: (page: number) => void;
  onRegenerateOverview: () => void;
  onSummarizePage: (useVision?: boolean, detailed?: boolean) => void;
  onAskQuestion: (question: string, images?: ChatImageAttachment[]) => void;
  onClearPageChat: () => void;
  onOpenQuiz: () => void;
  onExportMarkdownFile: () => void;
  onCopyMarkdownNotes: () => Promise<void>;
  onExportAnnotatedPdf: () => Promise<void>;
  onOpenSettings: () => void;
}

const QUICK_PROMPTS = [
  '이 페이지 핵심을 더 쉽게 비유해서 설명해줘',
  '여기서 꼭 기억해야 할 개념 3가지만 정리해줘',
  '앞 내용과 어떻게 연결되는 부분이야?',
];

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

function extractCleanSelectionText(sel: Selection): string {
  if (sel.rangeCount === 0) return '';
  const range = sel.getRangeAt(0);
  const fragment = range.cloneContents();

  // Remove hidden KaTeX MathML nodes so formulas aren't duplicated vertically
  fragment.querySelectorAll('.katex-mathml').forEach((el) => el.remove());

  // Normalize line breaks inside rendered KaTeX HTML spans
  fragment.querySelectorAll('.katex-html').forEach((el) => {
    const clean = (el.textContent || '').replace(/\s+/g, ' ').trim();
    el.textContent = clean;
  });

  const holder = document.createElement('div');
  holder.appendChild(fragment);
  const raw = holder.textContent || sel.toString();
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const TutorPanel: React.FC<TutorPanelProps> = ({
  hasDocument,
  pageNumber,
  pageCount,
  allPages,
  extractProgress,
  documentOverview,
  overviewLoading,
  overviewError,
  pageData,
  summaryLoading,
  summaryStreamText,
  summaryError,
  chatLoading,
  chatStreamText,
  chatError,
  activeModelLabel,
  externalDraft,
  exportingPdf,
  onCaptureCurrentPage,
  onJumpToPage,
  onRegenerateOverview,
  onSummarizePage,
  onAskQuestion,
  onClearPageChat,
  onOpenQuiz,
  onExportMarkdownFile,
  onCopyMarkdownNotes,
  onExportAnnotatedPdf,
  onOpenSettings,
}) => {
  const [input, setInput] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [historyDraft, setHistoryDraft] = useState('');
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [attachingImage, setAttachingImage] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [notesSearchOpen, setNotesSearchOpen] = useState(false);
  const [notesQuery, setNotesQuery] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [copiedNotes, setCopiedNotes] = useState(false);
  const [chatSelectionPopup, setChatSelectionPopup] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  // Chronological list of previously sent user prompts (deduplicating consecutive duplicates)
  const userPromptHistory = React.useMemo(() => {
    const msgs: ChatMessage[] = [];
    for (const p of Object.values(allPages)) {
      for (const m of p.messages ?? []) {
        if (m.role === 'user' && m.content.trim()) {
          msgs.push(m);
        }
      }
    }
    msgs.sort((a, b) => a.createdAt - b.createdAt);
    const deduped: string[] = [];
    for (const m of msgs) {
      if (deduped[deduped.length - 1] !== m.content) {
        deduped.push(m.content);
      }
    }
    return deduped;
  }, [allPages]);

  useEffect(() => {
    setHistoryIndex(-1);
  }, [pageNumber]);

  useEffect(() => {
    const container = scrollAreaRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: chatStreamText ? 'auto' : 'smooth',
    });
  }, [pageData.messages.length, chatLoading, chatStreamText]);

  // Auto-grow textarea height as the user types or quotes multiple lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [input]);

  // Accept quoted text or snipped region image from PdfViewer
  useEffect(() => {
    if (!externalDraft) return;
    if (externalDraft.text) {
      setInput((prev) => (prev ? `${prev}\n${externalDraft.text}` : externalDraft.text!));
    }
    if (externalDraft.image) {
      setPendingImages((prev) => [...prev, externalDraft.image!]);
    }
    setTimeout(() => textareaRef.current?.focus(), 30);
  }, [externalDraft]);

  const attachImageDataUrl = async (dataUrl: string, fileName?: string) => {
    setAttachingImage(true);
    try {
      const saved = await window.pdfTeacher.saveImageAttachment(dataUrl, fileName);
      setPendingImages((prev) => [...prev, saved]);
    } catch (err) {
      console.error('Failed to save image attachment:', err);
    } finally {
      setAttachingImage(false);
    }
  };

  const attachFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    for (const file of list) {
      const dataUrl = await fileToDataUrl(file);
      if (dataUrl) {
        await attachImageDataUrl(dataUrl, file.name);
      }
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData.items);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      await attachFiles(imageFiles);
    }
  };

  const handleCapturePage = async () => {
    const dataUrl = onCaptureCurrentPage();
    if (!dataUrl) return;
    await attachImageDataUrl(dataUrl, `page-${pageNumber}.png`);
  };

  const handleSend = (text?: string) => {
    const q = (text ?? input).trim();
    if ((!q && pendingImages.length === 0) || chatLoading || !hasDocument) return;
    const imgs = pendingImages.length > 0 ? [...pendingImages] : undefined;
    setInput('');
    setHistoryIndex(-1);
    setHistoryDraft('');
    setPendingImages([]);
    onAskQuestion(q, imgs);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
      return;
    }

    if (
      e.key === 'ArrowUp' &&
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      userPromptHistory.length > 0
    ) {
      const el = e.currentTarget;
      const onFirstLine =
        el.selectionStart === el.selectionEnd &&
        !el.value.slice(0, el.selectionStart).includes('\n');
      if (el.value === '' || onFirstLine) {
        e.preventDefault();
        const nextIndex =
          historyIndex === -1 ? userPromptHistory.length - 1 : Math.max(0, historyIndex - 1);
        if (historyIndex === -1) {
          setHistoryDraft(input);
        }
        const nextText = userPromptHistory[nextIndex];
        setHistoryIndex(nextIndex);
        setInput(nextText);
        requestAnimationFrame(() => {
          const ta = textareaRef.current;
          if (ta) {
            ta.selectionStart = ta.selectionEnd = nextText.length;
          }
        });
      }
      return;
    }

    if (
      e.key === 'ArrowDown' &&
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      historyIndex !== -1
    ) {
      const el = e.currentTarget;
      const onLastLine =
        el.selectionStart === el.selectionEnd &&
        !el.value.slice(el.selectionEnd).includes('\n');
      if (onLastLine) {
        e.preventDefault();
        if (historyIndex >= userPromptHistory.length - 1) {
          setHistoryIndex(-1);
          setInput(historyDraft);
          requestAnimationFrame(() => {
            const ta = textareaRef.current;
            if (ta) {
              ta.selectionStart = ta.selectionEnd = historyDraft.length;
            }
          });
        } else {
          const nextIndex = historyIndex + 1;
          const nextText = userPromptHistory[nextIndex];
          setHistoryIndex(nextIndex);
          setInput(nextText);
          requestAnimationFrame(() => {
            const ta = textareaRef.current;
            if (ta) {
              ta.selectionStart = ta.selectionEnd = nextText.length;
            }
          });
        }
      }
    }
  };

  const handleChatAreaMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !scrollAreaRef.current) {
      setChatSelectionPopup(null);
      return;
    }

    const range = sel.getRangeAt(0);
    if (!scrollAreaRef.current.contains(range.commonAncestorContainer)) {
      setChatSelectionPopup(null);
      return;
    }

    const selectedText = extractCleanSelectionText(sel);
    if (!selectedText) {
      setChatSelectionPopup(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const containerRect = scrollAreaRef.current.getBoundingClientRect();
    const x = Math.max(
      95,
      Math.min(containerRect.width - 95, rect.left - containerRect.left + rect.width / 2)
    );
    const y = Math.max(
      12,
      rect.top - containerRect.top + scrollAreaRef.current.scrollTop - 42
    );

    setChatSelectionPopup({ text: selectedText, x, y });
  };

  const quoteToInput = (text: string) => {
    const formatted = `> ${text.replace(/\n/g, '\n> ')}\n\n`;
    setInput((prev) => (prev ? `${prev}\n${formatted}` : formatted));
    setChatSelectionPopup(null);
    window.getSelection()?.removeAllRanges();
    setTimeout(() => textareaRef.current?.focus(), 30);
  };

  // Search across all saved AI summaries, Q&A messages, and text notes in this document
  const notesMatches = React.useMemo(() => {
    const q = notesQuery.trim().toLowerCase();
    if (!q) return [];
    const results: { page: number; kind: '요약' | 'Q&A' | '메모'; snippet: string }[] = [];

    const makeSnippet = (raw: string) => {
      const idx = raw.toLowerCase().indexOf(q);
      if (idx === -1) return null;
      const start = Math.max(0, idx - 22);
      const end = Math.min(raw.length, idx + q.length + 52);
      return (
        (start > 0 ? '…' : '') +
        raw.slice(start, end).replace(/\s+/g, ' ').trim() +
        (end < raw.length ? '…' : '')
      );
    };

    const pageNums = Object.keys(allPages)
      .map(Number)
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => a - b);

    for (const p of pageNums) {
      const pd = allPages[p];
      if (!pd) continue;

      if (pd.summary) {
        const s = makeSnippet(pd.summary);
        if (s) results.push({ page: p, kind: '요약', snippet: s });
      }
      for (const msg of pd.messages || []) {
        const s = makeSnippet(msg.content);
        if (s) {
          results.push({ page: p, kind: 'Q&A', snippet: s });
          break; // one Q&A hit per page for clean list
        }
      }
      for (const note of pd.textNotes || []) {
        const s = makeSnippet(note.text);
        if (s) {
          results.push({ page: p, kind: '메모', snippet: s });
          break;
        }
      }
    }
    return results;
  }, [notesQuery, allPages]);

  if (!hasDocument) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 bg-[#161513] text-center">
        <div className="w-12 h-12 rounded-xl bg-[#1c1a18] border border-[#efe9de]/[0.08] flex items-center justify-center text-[#8a847a] mb-4">
          <BookOpen className="w-5 h-5" strokeWidth={1.6} />
        </div>
        <h2 className="text-[15px] font-semibold text-[#efe9de] mb-1.5">페이지 학습 노트</h2>
        <p className="text-xs text-[#8a847a] max-w-xs leading-relaxed">
          좌측에서 PDF를 열면 전체 문서를 먼저 파악한 뒤,
          <br />
          보고 있는 페이지마다 핵심을 정리하고 질문에 답해 드립니다.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col bg-[#161513] overflow-clip">
      {/* Sub-header: Page indicator + Full Document Context Toggle */}
      <div className="h-10 shrink-0 px-4 border-b border-[#efe9de]/[0.08] bg-[#12110f] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-mono text-xs font-medium text-[#d49b54] tabular-nums shrink-0">
            P.{pageNumber}
            <span className="text-[#7c766d]"> / {pageCount}</span>
          </span>
          <span className="w-px h-3 bg-[#efe9de]/[0.1]" />
          <span className="text-xs text-[#8a847a] truncate">페이지 노트</span>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          <button
            onClick={() => setNotesSearchOpen((v) => !v)}
            className={`h-7 w-7 inline-flex items-center justify-center rounded-md text-xs transition-colors cursor-pointer border ${
              notesSearchOpen
                ? 'bg-[#262421] border-[#efe9de]/[0.14] text-[#efe9de]'
                : 'bg-transparent border-transparent text-[#8a847a] hover:text-[#efe9de] hover:bg-[#1c1a18]'
            }`}
            title="내 AI 노트 전체 검색 (요약 · Q&A · 메모)"
          >
            <Search className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>

          <button
            onClick={() => setOverviewOpen((v) => !v)}
            className={`h-7 inline-flex items-center gap-1.5 px-2 rounded-md text-xs transition-colors cursor-pointer border ${
              overviewOpen
                ? 'bg-[#262421] border-[#efe9de]/[0.14] text-[#efe9de]'
                : 'bg-transparent border-transparent text-[#aaa398] hover:text-[#efe9de] hover:bg-[#1c1a18]'
            }`}
            title="PDF 전체 문서 개요 보기"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
            <span className="hidden xl:inline">전체 맥락</span>
            {overviewLoading ? (
              <Loader2 className="w-3 h-3 animate-spin text-[#8a847a]" />
            ) : overviewOpen ? (
              <ChevronUp className="w-3 h-3 text-[#7c766d]" />
            ) : (
              <ChevronDown className="w-3 h-3 text-[#7c766d]" />
            )}
          </button>

          <button
            onClick={onOpenQuiz}
            className="h-7 inline-flex items-center gap-1.5 px-2 rounded-md text-xs bg-transparent border border-transparent text-[#aaa398] hover:bg-[#1c1a18] hover:text-[#efe9de] transition-colors cursor-pointer"
            title="시험 대비 예상 퀴즈 만들기"
          >
            <GraduationCap className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
            <span className="hidden xl:inline">퀴즈</span>
          </button>

          <button
            onClick={() => setExportMenuOpen((v) => !v)}
            className="h-7 inline-flex items-center gap-1.5 px-2 rounded-md text-xs bg-transparent border border-transparent text-[#aaa398] hover:bg-[#1c1a18] hover:text-[#efe9de] transition-colors cursor-pointer"
            title="공부 노트 내보내기"
          >
            <Download className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
            <span className="hidden xl:inline">내보내기</span>
          </button>

          {exportMenuOpen && (
            <div className="absolute right-0 top-9 w-52 rounded-xl bg-[#1c1a18] border border-[#efe9de]/[0.12] shadow-xl p-1.5 z-30 space-y-0.5">
              <button
                onClick={async () => {
                  setExportMenuOpen(false);
                  await onExportAnnotatedPdf();
                }}
                disabled={exportingPdf}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#262421] disabled:opacity-50 text-xs text-[#efe9de] cursor-pointer text-left"
              >
                {exportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d49b54]" />
                ) : (
                  <FileDown className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
                )}
                필기 포함 PDF(.pdf) 저장
              </button>
              <button
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportMarkdownFile();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#262421] text-xs text-[#efe9de] cursor-pointer text-left"
              >
                <Download className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
                공부 노트 Markdown(.md)
              </button>
              <button
                onClick={async () => {
                  await onCopyMarkdownNotes();
                  setCopiedNotes(true);
                  setTimeout(() => {
                    setCopiedNotes(false);
                    setExportMenuOpen(false);
                  }, 1200);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#262421] text-xs text-[#efe9de] cursor-pointer text-left"
              >
                {copiedNotes ? (
                  <Check className="w-3.5 h-3.5 text-[#4cc38a]" strokeWidth={1.6} />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
                )}
                {copiedNotes ? '복사 완료' : '클립보드 복사 (Notion용)'}
              </button>
            </div>
          )}

          {pageData.messages.length > 0 && (
            <button
              onClick={onClearPageChat}
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#7c766d] hover:text-[#e5484d] hover:bg-[#1c1a18] transition-colors cursor-pointer"
              title="이 페이지 대화 내역 비우기"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          )}
        </div>
      </div>

      {/* AI Notes Search Bar */}
      {notesSearchOpen && (
        <div className="shrink-0 px-4 py-2.5 border-b border-[#efe9de]/[0.08] bg-[#1c1a18] space-y-2">
          <div className="flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[#8a847a] shrink-0" strokeWidth={1.6} />
            <input
              type="text"
              autoFocus
              value={notesQuery}
              onChange={(e) => setNotesQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNotesSearchOpen(false);
              }}
              placeholder="요약 · Q&A · 메모 검색"
              className="flex-1 bg-[#161513] border border-[#efe9de]/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#efe9de] placeholder-[#7c766d] focus:outline-none focus:border-[#d49b54]/60"
            />
            {notesQuery.trim() && (
              <span className="text-[11px] font-mono text-[#8a847a] tabular-nums shrink-0">
                {notesMatches.length}건
              </span>
            )}
            <button
              onClick={() => setNotesSearchOpen(false)}
              className="p-1 rounded hover:bg-[#262421] text-[#8a847a] hover:text-[#efe9de] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>

          {notesQuery.trim() && (
            <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
              {notesMatches.length === 0 ? (
                <div className="py-2 text-center text-xs text-[#7c766d]">
                  일치하는 노트 기록이 없습니다.
                </div>
              ) : (
                notesMatches.slice(0, 30).map((hit, idx) => (
                  <button
                    key={`${hit.page}-${hit.kind}-${idx}`}
                    onClick={() => onJumpToPage(hit.page)}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs cursor-pointer transition-colors ${
                      hit.page === pageNumber
                        ? 'bg-[#262421] text-[#efe9de]'
                        : 'hover:bg-[#262421]/60 text-[#aaa398]'
                    }`}
                  >
                    <span className="shrink-0 font-mono font-medium text-[#d49b54] tabular-nums w-9">
                      {hit.page}쪽
                    </span>
                    <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                      {hit.kind}
                    </span>
                    <span className="truncate text-zinc-400">{hit.snippet}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Full Document Context Card */}
      {overviewOpen && (
        <div className="shrink-0 max-h-60 overflow-y-auto px-4 py-3 bg-emerald-950/20 border-b border-emerald-500/20">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              전체 문서 컨텍스트 (모든 페이지 설명·Q&amp;A에 자동 반영)
            </span>
            <button
              onClick={onRegenerateOverview}
              disabled={overviewLoading}
              className="inline-flex items-center gap-1 text-[11px] text-emerald-300/80 hover:text-emerald-200 disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${overviewLoading ? 'animate-spin' : ''}`} />
              다시 파악
            </button>
          </div>
          {extractProgress && extractProgress.done < extractProgress.total ? (
            <div className="text-xs text-zinc-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              전체 텍스트 추출 중... ({extractProgress.done} / {extractProgress.total}쪽)
            </div>
          ) : overviewLoading ? (
            <div className="text-xs text-zinc-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              문서 전체 개요를 정리하는 중...
            </div>
          ) : overviewError ? (
            <div className="text-xs text-rose-300 whitespace-pre-wrap">{overviewError}</div>
          ) : documentOverview ? (
            <MarkdownContent content={documentOverview} />
          ) : (
            <button
              onClick={onRegenerateOverview}
              className="text-xs text-emerald-300 underline cursor-pointer"
            >
              전체 문서 개요 생성하기
            </button>
          )}
        </div>
      )}

      {/* Main Scrollable Content: Page Summary + Page-specific Chat */}
      <div
        ref={scrollAreaRef}
        onMouseUp={handleChatAreaMouseUp}
        onScroll={() => setChatSelectionPopup(null)}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4 relative"
      >
        {/* Floating Selection Popup inside AI Summary / Chat */}
        {chatSelectionPopup && (
          <div
            style={{ left: `${chatSelectionPopup.x}px`, top: `${chatSelectionPopup.y}px` }}
            className="absolute -translate-x-1/2 z-30 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#1c1a18] border border-[#efe9de]/[0.14] shadow-xl"
            onMouseDown={(e) => e.preventDefault()}
          >
            <button
              onClick={() => quoteToInput(chatSelectionPopup.text)}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[#262421] text-xs text-[#efe9de] cursor-pointer"
            >
              <MessageSquareQuote className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
              인용
            </button>
            <button
              onClick={() => {
                const q = `방금 설명 중 아래 부분에 대해 더 자세히 쉽게 설명해줘:\n\n> ${chatSelectionPopup.text.replace(/\n/g, '\n> ')}`;
                setChatSelectionPopup(null);
                window.getSelection()?.removeAllRanges();
                handleSend(q);
              }}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[#262421] text-xs text-[#efe9de] cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#d49b54]" strokeWidth={1.6} />
              더 자세히
            </button>
          </div>
        )}
        {/* Page Summary Card */}
        <section className="rounded-xl bg-[#1c1a18] border border-[#efe9de]/[0.08] overflow-hidden relative">
          <div className="px-4 py-2.5 border-b border-[#efe9de]/[0.08] flex items-center justify-between gap-2 bg-[#1c1a18] border-l-2 border-l-[#d49b54]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13px] font-semibold text-[#efe9de] shrink-0 tabular-nums">
                {pageNumber}쪽 핵심 설명
              </span>
              {pageData.summaryModel && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#262421] hover:bg-[#2f2c28] text-[#8a847a] hover:text-[#efe9de] truncate transition-colors cursor-pointer"
                  title="클릭하여 핵심 설명 전용 모델 변경"
                >
                  {pageData.summaryModel}
                </button>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                onClick={() => onSummarizePage(false, true)}
                disabled={summaryLoading}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#d49b54] hover:text-[#e0ab66] hover:bg-[#262421] disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                title="이 페이지의 원리·수식·예시까지 자세히 해설"
              >
                <BookOpen className="w-3 h-3" strokeWidth={1.6} />
                자세히 설명
              </button>
              <button
                onClick={() => onSummarizePage(true, false)}
                disabled={summaryLoading}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#aaa398] hover:text-[#efe9de] hover:bg-[#262421] disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                title="현재 페이지 화면(그래프·표·수식 이미지)을 직접 보고 다시 설명"
              >
                <Eye className="w-3 h-3" strokeWidth={1.6} />
                화면 보고 설명
              </button>
              <button
                onClick={() => onSummarizePage(false, false)}
                disabled={summaryLoading}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#aaa398] hover:text-[#efe9de] hover:bg-[#262421] disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                title="이 페이지 다시 설명"
              >
                <RefreshCw className={`w-3 h-3 ${summaryLoading ? 'animate-spin' : ''}`} strokeWidth={1.6} />
                {pageData.summary ? '다시 설명' : '설명 생성'}
              </button>
            </div>
          </div>

          <div className="p-4">
            {summaryLoading ? (
              summaryStreamText ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#8a847a]">
                    <Loader2 className="w-3 h-3 animate-spin text-[#d49b54]" />
                    <span>{activeModelLabel} 작성 중</span>
                  </div>
                  <MarkdownContent content={summaryStreamText} />
                </div>
              ) : (
                <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-center">
                  <Loader2 className="w-4 h-4 animate-spin text-[#d49b54]" />
                  <div className="text-xs text-[#aaa398]">
                    <span className="font-medium text-[#efe9de]">{activeModelLabel}</span>가{' '}
                    {pageNumber}쪽을 읽고 정리하는 중
                  </div>
                </div>
              )
            ) : summaryError ? (
              <div className="rounded-lg bg-[#e5484d]/10 border border-[#e5484d]/25 p-3 space-y-2">
                <div className="flex items-start gap-2 text-xs text-[#f2b8ba]">
                  <AlertCircle className="w-4 h-4 text-[#e5484d] shrink-0 mt-0.5" strokeWidth={1.6} />
                  <div className="whitespace-pre-wrap leading-relaxed">{summaryError}</div>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => onSummarizePage(false)}
                    className="px-2.5 py-1 rounded-md bg-[#262421] hover:bg-[#2f2c28] text-[#efe9de] text-xs cursor-pointer"
                  >
                    다시 시도
                  </button>
                  <button
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-transparent hover:bg-[#262421] text-[#aaa398] hover:text-[#efe9de] text-xs cursor-pointer"
                  >
                    <Settings className="w-3 h-3" strokeWidth={1.6} />
                    AI 설정 열기
                  </button>
                </div>
              </div>
            ) : pageData.summary ? (
              <MarkdownContent content={pageData.summary} />
            ) : (
              <div className="py-4 text-center space-y-3">
                <p className="text-xs text-[#8a847a]">
                  아직 {pageNumber}쪽 설명이 생성되지 않았습니다.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    onClick={() => onSummarizePage(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#efe9de] hover:bg-white text-[#161513] text-xs font-medium cursor-pointer transition-colors"
                  >
                    이 페이지 설명 생성
                  </button>
                  <button
                    onClick={() => onSummarizePage(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#262421] hover:bg-[#2f2c28] border border-[#efe9de]/[0.08] text-[#efe9de] text-xs font-medium cursor-pointer transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#8a847a]" strokeWidth={1.6} />
                    화면 보고 설명
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Page-specific Q&A Thread */}
        <section className="space-y-3">
          {pageData.messages.length === 0 ? (
            <div className="pt-1 space-y-2">
              <div className="text-xs text-[#7c766d]">
                {pageNumber}쪽에 대해 궁금한 점을 물어보세요 (이미지 ⌘V 붙여넣기 지원)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => handleSend(prompt)}
                    disabled={chatLoading}
                    className="px-2.5 py-1.5 rounded-lg bg-[#1c1a18] hover:bg-[#262421] border border-[#efe9de]/[0.08] text-xs text-[#aaa398] hover:text-[#efe9de] transition-colors cursor-pointer text-left"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            pageData.messages.map((msg: ChatMessage) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-xl px-3.5 py-2.5 space-y-2 ${
                    msg.role === 'user'
                      ? 'bg-[#262421] border border-[#efe9de]/[0.1] text-[#efe9de] text-[13.5px] leading-relaxed whitespace-pre-wrap shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                      : 'bg-[#1c1a18] border border-[#efe9de]/[0.08] text-[#efe9de]'
                  }`}
                >
                  {msg.role === 'assistant' && msg.modelLabel && (
                    <div className="text-[11px] font-mono text-[#7c766d]">
                      {msg.modelLabel}
                    </div>
                  )}

                  {msg.images && msg.images.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {msg.images.map((img) => (
                        <img
                          key={img.id}
                          src={img.dataUrl}
                          alt={img.fileName}
                          onClick={() => setPreviewImage(img.dataUrl)}
                          className="max-h-36 max-w-[220px] rounded-lg border border-[#efe9de]/[0.14] object-cover cursor-zoom-in hover:opacity-90 transition-opacity"
                        />
                      ))}
                    </div>
                  )}

                  {msg.content &&
                    (msg.role === 'user' ? (
                      <div>{msg.content}</div>
                    ) : (
                      <MarkdownContent content={msg.content} />
                    ))}
                </div>
              </div>
            ))
          )}

          {chatLoading && (
            <div className="flex justify-start">
              <div className="max-w-[92%] rounded-xl px-3.5 py-2.5 bg-[#1c1a18] border border-[#efe9de]/[0.08] space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-[#8a847a]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d49b54]" />
                  <span>{activeModelLabel} 답변 생성 중</span>
                </div>
                {chatStreamText && <MarkdownContent content={chatStreamText} />}
              </div>
            </div>
          )}

          {chatError && (
            <div className="rounded-lg bg-[#e5484d]/10 border border-[#e5484d]/25 p-3 text-xs text-[#f2b8ba] whitespace-pre-wrap">
              {chatError}
            </div>
          )}
        </section>
      </div>

      {/* Chat Input Box with Image Paste / Upload / Page Capture */}
      <div
        className={`shrink-0 p-3 border-t border-[#efe9de]/[0.08] bg-[#12110f] transition-colors ${
          isDraggingImage ? 'bg-[#d49b54]/[0.08] ring-1 ring-inset ring-[#d49b54]/60' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingImage(true);
        }}
        onDragLeave={() => setIsDraggingImage(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setIsDraggingImage(false);
          if (e.dataTransfer.files?.length) {
            await attachFiles(e.dataTransfer.files);
          }
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={async (e) => {
            if (e.target.files?.length) {
              await attachFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        <div className="rounded-xl bg-[#1c1a18] border border-[#efe9de]/[0.1] focus-within:border-[#d49b54]/60 px-3 py-2 transition-colors space-y-2">
          {/* Pending Image Previews */}
          {(pendingImages.length > 0 || attachingImage) && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {pendingImages.map((img) => (
                <div key={img.id} className="relative group">
                  <img
                    src={img.dataUrl}
                    alt={img.fileName}
                    onClick={() => setPreviewImage(img.dataUrl)}
                    className="h-14 w-14 rounded-lg object-cover border border-[#efe9de]/[0.14] cursor-zoom-in"
                  />
                  <button
                    onClick={() =>
                      setPendingImages((prev) => prev.filter((item) => item.id !== img.id))
                    }
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#262421] border border-[#efe9de]/[0.16] text-[#efe9de] hover:bg-[#e5484d] flex items-center justify-center cursor-pointer"
                    title="이미지 제거"
                  >
                    <X className="w-2.5 h-2.5" strokeWidth={1.8} />
                  </button>
                </div>
              ))}
              {attachingImage && (
                <div className="h-14 w-14 rounded-lg border border-[#efe9de]/[0.1] bg-[#262421] flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-[#d49b54]" />
                </div>
              )}
            </div>
          )}

          {/* Input Row */}
          <div className="flex items-end gap-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={chatLoading}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#8a847a] hover:text-[#efe9de] hover:bg-[#262421] transition-colors cursor-pointer shrink-0"
              title="이미지 파일 첨부 (또는 ⌘V 붙여넣기)"
            >
              <ImagePlus className="w-4 h-4" strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={handleCapturePage}
              disabled={chatLoading}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#8a847a] hover:text-[#efe9de] hover:bg-[#262421] transition-colors cursor-pointer shrink-0"
              title="현재 PDF 페이지 화면 캡처해서 첨부"
            >
              <Camera className="w-4 h-4" strokeWidth={1.6} />
            </button>

            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (historyIndex !== -1) setHistoryIndex(-1);
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              rows={1}
              placeholder={`${pageNumber}쪽 질문하기 (↑ 이전 질문)`}
              className="flex-1 bg-transparent text-[13.5px] text-[#efe9de] placeholder-[#7c766d] resize-none focus:outline-none max-h-[220px] overflow-y-auto leading-relaxed py-1.5"
            />

            <button
              onClick={() => handleSend()}
              disabled={(!input.trim() && pendingImages.length === 0) || chatLoading}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#efe9de] hover:bg-white disabled:bg-[#262421] disabled:text-[#5c5750] text-[#161513] transition-colors cursor-pointer disabled:cursor-default shrink-0"
              title="질문 보내기"
            >
              <Send className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </div>

      {/* Fullscreen Image Lightbox */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6 cursor-zoom-out"
        >
          <img
            src={previewImage}
            alt="첨부 이미지 확대"
            className="max-h-[90vh] max-w-[90vw] rounded-xl shadow-2xl border border-zinc-700"
          />
        </div>
      )}
    </div>
  );
};

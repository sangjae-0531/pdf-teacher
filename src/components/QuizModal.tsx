import React, { useEffect, useState } from 'react';
import { BookMarked, Check, Copy, GraduationCap, Loader2, RefreshCw, X } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';

export type QuizScope = 'current' | 'bookmarks' | 'all';

interface QuizModalProps {
  open: boolean;
  pageNumber: number;
  bookmarkCount: number;
  quizText: string;
  quizLoading: boolean;
  quizError: string | null;
  activeModelLabel: string;
  onGenerate: (scope: QuizScope, count: number) => void;
  onClose: () => void;
}

export const QuizModal: React.FC<QuizModalProps> = ({
  open,
  pageNumber,
  bookmarkCount,
  quizText,
  quizLoading,
  quizError,
  activeModelLabel,
  onGenerate,
  onClose,
}) => {
  const [scope, setScope] = useState<QuizScope>('current');
  const [count, setCount] = useState<number>(5);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (scope === 'bookmarks' && bookmarkCount === 0) {
      setScope('current');
    }
  }, [scope, bookmarkCount]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!quizText) return;
    await navigator.clipboard.writeText(quizText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#1c1a18] border border-[#efe9de]/[0.1] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#efe9de]/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[#8a847a]" strokeWidth={1.6} />
            <h2 className="text-sm font-semibold text-[#efe9de]">시험 대비 예상 퀴즈</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#262421] text-[#8a847a] hover:text-[#efe9de] cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Controls */}
        <div className="px-5 py-3 border-b border-[#efe9de]/[0.08] bg-[#161513] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setScope('current')}
              className={`px-2.5 py-1 rounded-lg text-xs cursor-pointer transition-colors ${
                scope === 'current'
                  ? 'bg-[#efe9de] text-[#161513] font-medium'
                  : 'bg-[#1c1a18] border border-[#efe9de]/[0.08] text-[#aaa398] hover:text-[#efe9de]'
              }`}
            >
              현재 {pageNumber}쪽
            </button>
            <button
              onClick={() => setScope('bookmarks')}
              disabled={bookmarkCount === 0}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs cursor-pointer disabled:opacity-40 disabled:cursor-default transition-colors ${
                scope === 'bookmarks'
                  ? 'bg-[#efe9de] text-[#161513] font-medium'
                  : 'bg-[#1c1a18] border border-[#efe9de]/[0.08] text-[#aaa398] hover:text-[#efe9de]'
              }`}
            >
              <BookMarked className="w-3 h-3 text-[#d49b54]" strokeWidth={1.6} />
              북마크 ({bookmarkCount})
            </button>
            <button
              onClick={() => setScope('all')}
              className={`px-2.5 py-1 rounded-lg text-xs cursor-pointer transition-colors ${
                scope === 'all'
                  ? 'bg-[#efe9de] text-[#161513] font-medium'
                  : 'bg-[#1c1a18] border border-[#efe9de]/[0.08] text-[#aaa398] hover:text-[#efe9de]'
              }`}
            >
              문서 전체
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value={3}>3문제</option>
              <option value={5}>5문제</option>
              <option value={8}>8문제</option>
            </select>

            <button
              onClick={() => onGenerate(scope, count)}
              disabled={quizLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1c2640] hover:bg-[#253356] border border-slate-600/60 disabled:opacity-50 text-xs font-medium text-zinc-100 cursor-pointer"
            >
              {quizLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {quizText ? '다시 출제' : '문제 만들기'}
            </button>
          </div>
        </div>

        {/* Quiz Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {quizError ? (
            <div className="rounded-lg bg-rose-950/35 border border-rose-500/30 p-3 text-xs text-rose-200 whitespace-pre-wrap">
              {quizError}
            </div>
          ) : quizText ? (
            <div className="space-y-3">
              {quizLoading && (
                <div className="flex items-center gap-2 text-xs text-indigo-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{activeModelLabel} 출제 중...</span>
                </div>
              )}
              <MarkdownContent content={quizText} />
            </div>
          ) : quizLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              <span className="text-xs">{activeModelLabel}가 예상 문제를 출제하는 중...</span>
            </div>
          ) : (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm text-zinc-300">출제 범위를 고르고 &apos;문제 만들기&apos;를 눌러보세요.</p>
              <p className="text-xs text-zinc-500">
                현재 페이지, ★ 북마크한 페이지, 또는 PDF 전체를 바탕으로 정답·해설 포함 예상 문제를 만들어 드립니다.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        {quizText && (
          <div className="px-5 py-3 border-t border-zinc-800 flex items-center justify-end gap-2">
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? '복사됨' : '문제 복사'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clampEffortForModel,
  DEFAULT_SETTINGS,
  getDefaultSummaryModelForProvider,
  getModelPreset,
  getModelsForProvider,
} from '../shared/models';
import type {
  AgyUsageResult,
  AnnotationStroke,
  AppSettings,
  ChatImageAttachment,
  ChatMessage,
  CliStatus,
  DocumentStudyState,
  LibraryFolder,
  LibraryItem,
  LibraryState,
  PageStudyData,
  ProviderId,
  RecentDocument,
  TextNoteAnnotation,
} from '../shared/types';
import { DocumentTabBar } from './components/DocumentTabBar';
import { LibrarySidebar } from './components/LibrarySidebar';
import { ModelSelectorBar } from './components/ModelSelectorBar';
import { PdfViewer } from './components/PdfViewer';
import { QuizModal, type QuizScope } from './components/QuizModal';
import { SettingsModal } from './components/SettingsModal';
import { TutorPanel } from './components/TutorPanel';
import { buildAnnotatedPdfBytes } from './lib/exportAnnotatedPdf';
import { buildStudyNotesMarkdown } from './lib/exportNotes';
import {
  buildSampledDocumentText,
  extractAllPagesText,
  extractOutline,
  loadPdfDocument,
  type PdfDocumentProxy,
  type PdfOutlineItem,
} from './lib/pdf';

const FOLDER_COLORS = ['indigo', 'emerald', 'amber', 'rose', 'sky', 'violet'];

const EMPTY_LIBRARY: LibraryState = {
  folders: [],
  items: [],
  openTabDocIds: [],
  activeDocId: null,
};

type StreamTarget =
  | { kind: 'summary'; docId: string; page: number }
  | { kind: 'chat'; docId: string; page: number }
  | { kind: 'quiz' };

function emptyPageData(pageNumber: number): PageStudyData {
  return {
    pageNumber,
    summary: null,
    messages: [],
  };
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [cliStatus, setCliStatus] = useState<CliStatus | null>(null);
  const [checkingCli, setCheckingCli] = useState(false);
  const [agyUsage, setAgyUsage] = useState<AgyUsageResult | null>(null);
  const [agyUsageLoading, setAgyUsageLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Sidebar & Library (folders + items + open tabs)
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [library, setLibrary] = useState<LibraryState>(EMPTY_LIBRARY);
  const [recentDocs, setRecentDocs] = useState<RecentDocument[]>([]);

  // Active Document State
  const [pdf, setPdf] = useState<PdfDocumentProxy | null>(null);
  const [docState, setDocState] = useState<DocumentStudyState | null>(null);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [pagesText, setPagesText] = useState<string[]>([]);
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [extractProgress, setExtractProgress] = useState<{ done: number; total: number } | null>(
    null
  );

  // Loading / streaming / error states (keyed by docId or `${docId}:${page}` so switching PDFs never loses background work)
  const [overviewLoadingByDoc, setOverviewLoadingByDoc] = useState<Record<string, boolean>>({});
  const [overviewErrorsByDoc, setOverviewErrorsByDoc] = useState<Record<string, string | null>>({});
  const [summarizingPages, setSummarizingPages] = useState<Record<string, boolean>>({});
  const [summaryStreamByPage, setSummaryStreamByPage] = useState<Record<string, string>>({});
  const [summaryErrors, setSummaryErrors] = useState<Record<string, string | null>>({});
  const [chatLoadingPages, setChatLoadingPages] = useState<Record<string, boolean>>({});
  const [chatStreamByPage, setChatStreamByPage] = useState<Record<string, string>>({});
  const [chatErrors, setChatErrors] = useState<Record<string, string | null>>({});

  // Draft injected from PdfViewer (quoted text or snipped region image)
  const [externalDraft, setExternalDraft] = useState<{
    id: number;
    text?: string;
    image?: ChatImageAttachment;
  } | null>(null);

  // Quiz modal state
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizText, setQuizText] = useState('');
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Split pane resize state
  const [leftWidthPct, setLeftWidthPct] = useState<number>(60);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const draggingSplitRef = useRef(false);
  const captureCanvasRef = useRef<(() => string | null) | null>(null);
  const rawPdfBytesRef = useRef<Uint8Array | null>(null);

  // Refs to avoid stale closures
  const docStateRef = useRef<DocumentStudyState | null>(null);
  docStateRef.current = docState;
  const docStatesCacheRef = useRef<Map<string, DocumentStudyState>>(new Map());
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const libraryRef = useRef<LibraryState>(library);
  libraryRef.current = library;
  const pagesTextRef = useRef<string[]>([]);
  pagesTextRef.current = pagesText;
  const autoAttemptedRef = useRef<Set<string>>(new Set());
  const overviewTriggeredRef = useRef<Set<string>>(new Set());
  const streamTargetsRef = useRef<Map<string, StreamTarget>>(new Map());
  const openDocSeqRef = useRef<number>(0);

  // Subscribe to real-time AI stream chunks
  useEffect(() => {
    const unsubscribe = window.pdfTeacher.onAiStreamChunk(({ requestId, accumulated }) => {
      const target = streamTargetsRef.current.get(requestId);
      if (!target) return;

      if (target.kind === 'quiz') {
        setQuizText(accumulated);
        return;
      }

      const key = `${target.docId}:${target.page}`;
      if (target.kind === 'summary') {
        setSummaryStreamByPage((prev) => ({ ...prev, [key]: accumulated }));
      } else if (target.kind === 'chat') {
        setChatStreamByPage((prev) => ({ ...prev, [key]: accumulated }));
      }
    });
    return unsubscribe;
  }, []);

  const persistLibrary = useCallback((next: LibraryState) => {
    setLibrary(next);
    libraryRef.current = next;
    window.pdfTeacher.saveLibrary(next);
  }, []);

  const refreshCliStatus = useCallback(async (targetSettings: AppSettings) => {
    setCheckingCli(true);
    try {
      const status = await window.pdfTeacher.checkCliStatus(targetSettings);
      setCliStatus(status);

      const isProviderReady = (p: ProviderId, s: AppSettings) => {
        if (p === 'agy-cli') return status.agy.installed;
        if (p === 'claude-cli') return status.claude.installed;
        if (p === 'codex-cli') return status.codex.installed;
        if (p === 'gemini-api') return Boolean(s.geminiApiKey.trim());
        if (p === 'anthropic-api') return Boolean(s.anthropicApiKey.trim());
        if (p === 'openai-api') return Boolean(s.openaiApiKey.trim());
        return false;
      };

      const current = settingsRef.current;
      if (!isProviderReady(current.provider, current)) {
        const fallbackOrder: ProviderId[] = [
          'agy-cli',
          'claude-cli',
          'codex-cli',
          'gemini-api',
          'anthropic-api',
          'openai-api',
        ];
        const firstReady = fallbackOrder.find((p) => isProviderReady(p, current));
        if (firstReady && firstReady !== current.provider) {
          const nextModels = getModelsForProvider(firstReady);
          const defaultModel = nextModels[0].id;
          const nextEffort = clampEffortForModel(current.effort, defaultModel);
          const nextSummaryModelId = current.summaryModelId
            ? getDefaultSummaryModelForProvider(firstReady)
            : '';
          const nextSummaryEffort = nextSummaryModelId
            ? clampEffortForModel(current.summaryEffort || 'low', nextSummaryModelId)
            : current.summaryEffort || 'low';
          const next: AppSettings = {
            ...current,
            provider: firstReady,
            modelId: defaultModel,
            effort: nextEffort,
            summaryModelId: nextSummaryModelId,
            summaryEffort: nextSummaryEffort,
          };
          setSettings(next);
          settingsRef.current = next;
          await window.pdfTeacher.saveSettings(next);
          if (firstReady === 'agy-cli' || firstReady === 'claude-cli') {
            const usageRes = await window.pdfTeacher.getAgyUsage(next);
            setAgyUsage(usageRes);
          } else {
            setAgyUsage(null);
          }
        }
      }
    } finally {
      setCheckingCli(false);
    }
  }, []);

  const usageReqIdRef = useRef(0);
  const refreshAgyUsage = useCallback(async (targetSettings?: AppSettings) => {
    const s = targetSettings ?? settingsRef.current;
    if (s.provider !== 'agy-cli' && s.provider !== 'claude-cli') {
      setAgyUsage(null);
      return;
    }
    const reqId = ++usageReqIdRef.current;
    setAgyUsageLoading(true);
    try {
      const res = await window.pdfTeacher.getAgyUsage(s);
      if (reqId === usageReqIdRef.current) {
        setAgyUsage(res);
      }
    } finally {
      if (reqId === usageReqIdRef.current) {
        setAgyUsageLoading(false);
      }
    }
  }, []);

  // Cmd+B / Ctrl+B shortcut for sidebar toggle
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Split pane mouse handlers
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingSplitRef.current || !workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftWidthPct(Math.max(35, Math.min(78, pct)));
    };
    const onMouseUp = () => {
      draggingSplitRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const persistDocState = useCallback(
    (next: DocumentStudyState) => {
      docStatesCacheRef.current.set(next.docId, next);
      setDocState(next);
      docStateRef.current = next;
      window.pdfTeacher.saveDocumentState(next).then(() => {
        window.pdfTeacher.loadRecentDocuments().then(setRecentDocs);
      });

      const curLib = libraryRef.current;
      const idx = curLib.items.findIndex((i) => i.docId === next.docId);
      if (idx >= 0) {
        const updatedItems = [...curLib.items];
        updatedItems[idx] = {
          ...updatedItems[idx],
          filePath: next.filePath,
          fileName: next.fileName,
          pageCount: next.pageCount,
          lastPage: next.lastPage,
          lastOpenedAt: next.lastOpenedAt,
        };
        persistLibrary({ ...curLib, items: updatedItems });
      }
    },
    [persistLibrary]
  );

  // Update a document's state even if the user has switched to another PDF in the meantime
  const updateDocumentById = useCallback(
    async (
      targetDocId: string,
      fallbackDoc: DocumentStudyState,
      updater: (doc: DocumentStudyState) => DocumentStudyState
    ): Promise<DocumentStudyState> => {
      if (docStateRef.current?.docId === targetDocId) {
        const updated = updater(docStateRef.current);
        persistDocState(updated);
        return updated;
      }
      const cached = docStatesCacheRef.current.get(targetDocId);
      const baseDoc =
        cached ?? (await window.pdfTeacher.loadDocumentState(targetDocId)) ?? fallbackDoc;
      if (docStateRef.current?.docId === targetDocId) {
        const updated = updater(docStateRef.current);
        persistDocState(updated);
        return updated;
      }
      const updated = updater(baseDoc);
      docStatesCacheRef.current.set(targetDocId, updated);
      await window.pdfTeacher.saveDocumentState(updated);
      window.pdfTeacher.loadRecentDocuments().then(setRecentDocs);
      return updated;
    },
    [persistDocState]
  );

  const handleUpdateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = { ...settingsRef.current, ...patch };
      setSettings(next);
      settingsRef.current = next;
      await window.pdfTeacher.saveSettings(next);
      if (
        patch.claudeCliPath !== undefined ||
        patch.agyCliPath !== undefined ||
        patch.codexCliPath !== undefined ||
        patch.geminiApiKey !== undefined ||
        patch.anthropicApiKey !== undefined ||
        patch.openaiApiKey !== undefined
      ) {
        refreshCliStatus(next);
      }
      if (patch.provider !== undefined || patch.modelId !== undefined) {
        void refreshAgyUsage(next);
      }
    },
    [refreshCliStatus, refreshAgyUsage]
  );

  const activeModelLabel = useMemo(() => {
    const preset = getModelPreset(settings.modelId);
    const name = settings.customModelOverride.trim() || preset.name;
    return `${name} (${settings.effort.toUpperCase()})`;
  }, [settings.modelId, settings.customModelOverride, settings.effort]);

  const runOverviewGeneration = useCallback(
    async (targetDoc: DocumentStudyState, extractedPages: string[]) => {
      const sampled = buildSampledDocumentText(extractedPages);
      if (!sampled.trim()) return;

      setOverviewLoadingByDoc((prev) => ({ ...prev, [targetDoc.docId]: true }));
      setOverviewErrorsByDoc((prev) => ({ ...prev, [targetDoc.docId]: null }));
      const res = await window.pdfTeacher.generateOverview({
        docTitle: targetDoc.fileName,
        pageCount: targetDoc.pageCount,
        sampledText: sampled,
        settings: settingsRef.current,
      });
      setOverviewLoadingByDoc((prev) => ({ ...prev, [targetDoc.docId]: false }));

      if (!res.ok || !res.text) {
        setOverviewErrorsByDoc((prev) => ({
          ...prev,
          [targetDoc.docId]: res.error || '전체 개요 생성에 실패했습니다.',
        }));
        return;
      }

      await updateDocumentById(targetDoc.docId, targetDoc, (doc) => ({
        ...doc,
        documentOverview: res.text!,
        documentOverviewModel: res.modelLabel,
      }));
    },
    [updateDocumentById]
  );

  const runPageSummary = useCallback(
    async (targetPage: number, isPrefetch = false, useVision = false, detailed = false) => {
      const currentDoc = docStateRef.current;
      if (!currentDoc) return;
      if (targetPage < 1 || targetPage > currentDoc.pageCount) return;

      const textList = pagesTextRef.current;
      const currentPageText = textList[targetPage - 1] ?? '';
      const prevPageText = targetPage > 1 ? (textList[targetPage - 2] ?? '') : '';
      const nextPageText = targetPage < currentDoc.pageCount ? (textList[targetPage] ?? '') : '';

      let pageImage: ChatImageAttachment | undefined;
      const shouldCaptureVision =
        !isPrefetch && (useVision || currentPageText.trim().length < 40);
      if (shouldCaptureVision) {
        const dataUrl = captureCanvasRef.current?.();
        if (dataUrl) {
          try {
            pageImage = await window.pdfTeacher.saveImageAttachment(
              dataUrl,
              `summary-page-${targetPage}.png`
            );
          } catch {
            // fallback to text-only if capture fails
          }
        }
      }

      const key = `${currentDoc.docId}:${targetPage}`;
      const requestId = `sum-${currentDoc.docId}-${targetPage}-${Date.now()}`;
      streamTargetsRef.current.set(requestId, {
        kind: 'summary',
        docId: currentDoc.docId,
        page: targetPage,
      });

      setSummarizingPages((prev) => ({ ...prev, [key]: true }));
      setSummaryStreamByPage((prev) => ({ ...prev, [key]: '' }));
      setSummaryErrors((prev) => ({ ...prev, [key]: null }));

      const res = await window.pdfTeacher.summarizePage({
        requestId: isPrefetch ? undefined : requestId,
        docTitle: currentDoc.fileName,
        pageCount: currentDoc.pageCount,
        pageNumber: targetPage,
        documentOverview: currentDoc.documentOverview,
        prevPageText,
        currentPageText,
        nextPageText,
        pageImage,
        detailed,
        settings: settingsRef.current,
      });

      streamTargetsRef.current.delete(requestId);
      setSummarizingPages((prev) => ({ ...prev, [key]: false }));
      setSummaryStreamByPage((prev) => ({ ...prev, [key]: '' }));

      if (!res.ok || !res.text) {
        if (!isPrefetch) {
          setSummaryErrors((prev) => ({
            ...prev,
            [key]: res.error || '페이지 설명 생성에 실패했습니다.',
          }));
        }
        return;
      }

      const updatedDoc = await updateDocumentById(currentDoc.docId, currentDoc, (doc) => {
        const existingPage = doc.pages[targetPage] ?? emptyPageData(targetPage);
        return {
          ...doc,
          pages: {
            ...doc.pages,
            [targetPage]: {
              ...existingPage,
              summary: res.text!,
              summaryModel: res.modelLabel,
              summaryUpdatedAt: Date.now(),
            },
          },
        };
      });

      // Background prefetch for the next page only if still viewing this document
      if (
        !isPrefetch &&
        settingsRef.current.prefetchNextPage &&
        docStateRef.current?.docId === updatedDoc.docId
      ) {
        const nextPage = targetPage + 1;
        const nextKey = `${updatedDoc.docId}:${nextPage}`;
        if (
          nextPage <= updatedDoc.pageCount &&
          !updatedDoc.pages[nextPage]?.summary &&
          !autoAttemptedRef.current.has(nextKey)
        ) {
          autoAttemptedRef.current.add(nextKey);
          runPageSummary(nextPage, true);
        }
      }
      if (!isPrefetch) {
        void refreshAgyUsage();
      }
    },
    [updateDocumentById, refreshAgyUsage]
  );

  const openPdfFromData = useCallback(
    async (
      filePath: string,
      fileName: string,
      data: Uint8Array,
      assignFolderId?: string | null
    ) => {
      const seq = ++openDocSeqRef.current;
      const loadedPdf = await loadPdfDocument(data);
      if (seq !== openDocSeqRef.current) {
        void loadedPdf.destroy();
        return;
      }
      const docId = await window.pdfTeacher.createDocId(filePath);
      const saved =
        docStatesCacheRef.current.get(docId) ?? (await window.pdfTeacher.loadDocumentState(docId));
      if (seq !== openDocSeqRef.current) {
        void loadedPdf.destroy();
        return;
      }
      rawPdfBytesRef.current = new Uint8Array(data);

      const initialPage = saved
        ? Math.min(Math.max(1, saved.lastPage), loadedPdf.numPages)
        : 1;

      const nextDoc: DocumentStudyState = saved
        ? {
            ...saved,
            filePath,
            fileName,
            pageCount: loadedPdf.numPages,
            lastPage: initialPage,
            lastOpenedAt: Date.now(),
          }
        : {
            docId,
            filePath,
            fileName,
            pageCount: loadedPdf.numPages,
            lastPage: initialPage,
            lastOpenedAt: Date.now(),
            documentOverview: null,
            bookmarkedPages: [],
            pages: {},
          };

      const curLib = libraryRef.current;
      const existingItem = curLib.items.find((i) => i.docId === docId);
      const updatedItem: LibraryItem = {
        docId,
        filePath,
        fileName,
        folderId:
          assignFolderId !== undefined ? assignFolderId : (existingItem?.folderId ?? null),
        pageCount: loadedPdf.numPages,
        lastPage: initialPage,
        lastOpenedAt: Date.now(),
      };
      const nextItems = existingItem
        ? curLib.items.map((i) => (i.docId === docId ? updatedItem : i))
        : [updatedItem, ...curLib.items];
      const nextOpenTabs = curLib.openTabDocIds.includes(docId)
        ? curLib.openTabDocIds
        : [...curLib.openTabDocIds, docId];

      persistLibrary({
        ...curLib,
        items: nextItems,
        openTabDocIds: nextOpenTabs,
        activeDocId: docId,
      });

      setPdf(loadedPdf);
      setPageNumber(initialPage);
      setPagesText([]);
      setOutline([]);
      setQuizText('');
      setQuizError(null);

      persistDocState(nextDoc);

      // Extract outline & full text in background
      extractOutline(loadedPdf).then((items) => {
        if (docStateRef.current?.docId === docId) setOutline(items);
      });

      setExtractProgress({ done: 0, total: loadedPdf.numPages });
      const extracted = await extractAllPagesText(loadedPdf, (done, total) => {
        if (seq === openDocSeqRef.current) {
          setExtractProgress({ done, total });
        }
      });

      if (seq !== openDocSeqRef.current || docStateRef.current?.docId !== docId) return;
      setPagesText(extracted);
      pagesTextRef.current = extracted;

      if (!nextDoc.documentOverview && !overviewTriggeredRef.current.has(docId)) {
        overviewTriggeredRef.current.add(docId);
        runOverviewGeneration(nextDoc, extracted);
      }
    },
    [persistDocState, persistLibrary, runOverviewGeneration]
  );

  const handleOpenByPath = useCallback(
    async (filePath: string, assignFolderId?: string | null, silentIfMissing = false) => {
      const result = await window.pdfTeacher.readPdfByPath(filePath);
      if (!result.canceled && result.filePath && result.fileName && result.data) {
        await openPdfFromData(result.filePath, result.fileName, result.data, assignFolderId);
        return;
      }
      if (!silentIfMissing && result.notFound) {
        window.alert(
          `PDF 파일을 찾을 수 없습니다.\n파일이 이동되었거나 삭제되었을 수 있습니다:\n${filePath}`
        );
      } else if (!silentIfMissing && result.error) {
        window.alert(`PDF 파일을 열지 못했습니다:\n${result.error}`);
      }
    },
    [openPdfFromData]
  );

  // Initial load
  useEffect(() => {
    (async () => {
      const [loadedSettings, loadedLibrary, recents] = await Promise.all([
        window.pdfTeacher.loadSettings(),
        window.pdfTeacher.loadLibrary(),
        window.pdfTeacher.loadRecentDocuments(),
      ]);
      setSettings(loadedSettings);
      settingsRef.current = loadedSettings;
      setLibrary(loadedLibrary);
      libraryRef.current = loadedLibrary;
      setRecentDocs(recents);
      await refreshCliStatus(loadedSettings);
      void refreshAgyUsage(loadedSettings);

      if (loadedLibrary.activeDocId) {
        const activeItem = loadedLibrary.items.find((i) => i.docId === loadedLibrary.activeDocId);
        if (activeItem && !activeItem.filePath.startsWith('dropped://')) {
          await handleOpenByPath(activeItem.filePath, undefined, true);
        }
      }
    })();
  }, [refreshCliStatus, handleOpenByPath]);

  const handleOpenDialog = useCallback(async () => {
    const result = await window.pdfTeacher.openPdfDialog();
    if (!result.canceled && result.filePath && result.fileName && result.data) {
      await openPdfFromData(result.filePath, result.fileName, result.data);
    }
  }, [openPdfFromData]);

  const handleDropPdfFiles = useCallback(
    async (files: FileList | File[], folderId?: string | null) => {
      const pdfFiles = Array.from(files).filter(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
      );
      if (pdfFiles.length === 0) return;

      const resolved: { file: File; filePath: string; isRealPath: boolean }[] = pdfFiles.map(
        (file) => {
          let realPath = '';
          try {
            realPath = window.pdfTeacher.getPathForFile(file) || '';
          } catch {
            realPath = (file as File & { path?: string }).path || '';
          }
          if (realPath) {
            return { file, filePath: realPath, isRealPath: true };
          }
          return {
            file,
            filePath: `dropped://${file.name}:${file.size}`,
            isRealPath: false,
          };
        }
      );

      const cur = libraryRef.current;
      const nextItems = [...cur.items];

      for (const entry of resolved) {
        const docId = await window.pdfTeacher.createDocId(entry.filePath);
        const existingIdx = nextItems.findIndex((i) => i.docId === docId);
        if (existingIdx >= 0) {
          if (folderId !== undefined) {
            nextItems[existingIdx] = { ...nextItems[existingIdx], folderId };
          }
        } else {
          nextItems.unshift({
            docId,
            filePath: entry.filePath,
            fileName: entry.file.name,
            folderId: folderId ?? null,
            pageCount: 0,
            lastPage: 1,
            lastOpenedAt: Date.now(),
          });
        }
      }

      const nextFolders = folderId
        ? cur.folders.map((f) => (f.id === folderId ? { ...f, collapsed: false } : f))
        : cur.folders;

      persistLibrary({ ...cur, folders: nextFolders, items: nextItems });

      const first = resolved[0];
      if (first.isRealPath) {
        await handleOpenByPath(first.filePath, folderId);
      } else {
        const buffer = await first.file.arrayBuffer();
        await openPdfFromData(first.filePath, first.file.name, new Uint8Array(buffer), folderId);
      }
    },
    [persistLibrary, handleOpenByPath, openPdfFromData]
  );

  // Library folder & item actions
  const handleCreateFolder = useCallback(
    (name: string) => {
      const cur = libraryRef.current;
      const color = FOLDER_COLORS[cur.folders.length % FOLDER_COLORS.length];
      const folder: LibraryFolder = {
        id: `folder-${Date.now()}`,
        name,
        color,
        createdAt: Date.now(),
        collapsed: false,
      };
      persistLibrary({ ...cur, folders: [...cur.folders, folder] });
    },
    [persistLibrary]
  );

  const handleRenameFolder = useCallback(
    (folderId: string, name: string) => {
      const cur = libraryRef.current;
      persistLibrary({
        ...cur,
        folders: cur.folders.map((f) => (f.id === folderId ? { ...f, name } : f)),
      });
    },
    [persistLibrary]
  );

  const handleDeleteFolder = useCallback(
    (folderId: string) => {
      const cur = libraryRef.current;
      persistLibrary({
        ...cur,
        folders: cur.folders.filter((f) => f.id !== folderId),
        items: cur.items.map((item) =>
          item.folderId === folderId ? { ...item, folderId: null } : item
        ),
      });
    },
    [persistLibrary]
  );

  const handleToggleFolderCollapse = useCallback(
    (folderId: string) => {
      const cur = libraryRef.current;
      persistLibrary({
        ...cur,
        folders: cur.folders.map((f) =>
          f.id === folderId ? { ...f, collapsed: !f.collapsed } : f
        ),
      });
    },
    [persistLibrary]
  );

  const handleAddPdfsToFolder = useCallback(
    async (folderId: string | null) => {
      const selected = await window.pdfTeacher.selectPdfsDialog();
      if (selected.length === 0) return;

      const cur = libraryRef.current;
      const nextItems = [...cur.items];

      for (const file of selected) {
        const docId = await window.pdfTeacher.createDocId(file.filePath);
        const existingIdx = nextItems.findIndex((i) => i.docId === docId);
        if (existingIdx >= 0) {
          nextItems[existingIdx] = { ...nextItems[existingIdx], folderId };
        } else {
          nextItems.unshift({
            docId,
            filePath: file.filePath,
            fileName: file.fileName,
            folderId,
            pageCount: 0,
            lastPage: 1,
            lastOpenedAt: Date.now(),
          });
        }
      }

      const nextFolders = folderId
        ? cur.folders.map((f) => (f.id === folderId ? { ...f, collapsed: false } : f))
        : cur.folders;

      persistLibrary({ ...cur, folders: nextFolders, items: nextItems });
      await handleOpenByPath(selected[0].filePath, folderId);
    },
    [persistLibrary, handleOpenByPath]
  );

  const handleMoveItemToFolder = useCallback(
    (docId: string, folderId: string | null) => {
      const cur = libraryRef.current;
      persistLibrary({
        ...cur,
        items: cur.items.map((i) => (i.docId === docId ? { ...i, folderId } : i)),
      });
    },
    [persistLibrary]
  );

  const handleCloseTab = useCallback(
    async (docId: string) => {
      const cur = libraryRef.current;
      const nextTabs = cur.openTabDocIds.filter((id) => id !== docId);
      const isClosingActive = cur.activeDocId === docId;

      if (!isClosingActive) {
        persistLibrary({ ...cur, openTabDocIds: nextTabs });
        return;
      }

      const nextActiveId = nextTabs.length > 0 ? nextTabs[nextTabs.length - 1] : null;
      persistLibrary({ ...cur, openTabDocIds: nextTabs, activeDocId: nextActiveId });

      if (nextActiveId) {
        const nextItem = cur.items.find((i) => i.docId === nextActiveId);
        if (nextItem) {
          await handleOpenByPath(nextItem.filePath);
          return;
        }
      }

      openDocSeqRef.current += 1;
      rawPdfBytesRef.current = null;
      setPdf(null);
      setDocState(null);
      docStateRef.current = null;
      setPagesText([]);
      setOutline([]);
      setExtractProgress(null);
    },
    [persistLibrary, handleOpenByPath]
  );

  const handleRemoveItem = useCallback(
    async (docId: string) => {
      const cur = libraryRef.current;
      const wasOpen = cur.openTabDocIds.includes(docId);
      const nextItems = cur.items.filter((i) => i.docId !== docId);
      const nextTabs = cur.openTabDocIds.filter((id) => id !== docId);
      const isRemovingActive = cur.activeDocId === docId;
      const nextActiveId = isRemovingActive
        ? nextTabs.length > 0
          ? nextTabs[nextTabs.length - 1]
          : null
        : cur.activeDocId;

      persistLibrary({
        ...cur,
        items: nextItems,
        openTabDocIds: nextTabs,
        activeDocId: nextActiveId,
      });

      if (wasOpen && isRemovingActive) {
        if (nextActiveId) {
          const nextItem = nextItems.find((i) => i.docId === nextActiveId);
          if (nextItem) {
            await handleOpenByPath(nextItem.filePath);
            return;
          }
        }
        setPdf(null);
        setDocState(null);
        docStateRef.current = null;
        setPagesText([]);
        setOutline([]);
        setExtractProgress(null);
      }
    },
    [persistLibrary, handleOpenByPath]
  );

  const handleSelectLibraryItem = useCallback(
    async (item: LibraryItem) => {
      if (docStateRef.current?.docId === item.docId) return;
      await handleOpenByPath(item.filePath);
    },
    [handleOpenByPath]
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      setPageNumber(nextPage);
      const current = docStateRef.current;
      if (current) {
        persistDocState({
          ...current,
          lastPage: nextPage,
          lastOpenedAt: Date.now(),
        });
      }
    },
    [persistDocState]
  );

  const handleToggleBookmark = useCallback(
    (targetPage: number) => {
      const current = docStateRef.current;
      if (!current) return;
      const prev = current.bookmarkedPages ?? [];
      const next = prev.includes(targetPage)
        ? prev.filter((p) => p !== targetPage)
        : [...prev, targetPage].sort((a, b) => a - b);
      persistDocState({ ...current, bookmarkedPages: next });
    },
    [persistDocState]
  );

  const handleRotatePage = useCallback(() => {
    const current = docStateRef.current;
    if (!current) return;
    const existing = current.pages[pageNumber] ?? emptyPageData(pageNumber);
    const nextRotation = ((existing.rotation ?? 0) + 90) % 360;
    persistDocState({
      ...current,
      pages: {
        ...current.pages,
        [pageNumber]: {
          ...existing,
          rotation: nextRotation,
        },
      },
    });
  }, [pageNumber, persistDocState]);

  const handleAddAnnotation = useCallback(
    (stroke: AnnotationStroke) => {
      const current = docStateRef.current;
      if (!current) return;
      const existing = current.pages[pageNumber] ?? emptyPageData(pageNumber);
      const prevStrokes = existing.annotations ?? [];
      persistDocState({
        ...current,
        pages: {
          ...current.pages,
          [pageNumber]: {
            ...existing,
            annotations: [...prevStrokes, stroke],
          },
        },
      });
    },
    [pageNumber, persistDocState]
  );

  const handleEraseAnnotation = useCallback(
    (strokeId: string) => {
      const current = docStateRef.current;
      if (!current) return;
      const existing = current.pages[pageNumber];
      if (!existing?.annotations?.length) return;
      persistDocState({
        ...current,
        pages: {
          ...current.pages,
          [pageNumber]: {
            ...existing,
            annotations: existing.annotations.filter((s) => s.id !== strokeId),
          },
        },
      });
    },
    [pageNumber, persistDocState]
  );

  const handleUndoAnnotation = useCallback(() => {
    const current = docStateRef.current;
    if (!current) return;
    const existing = current.pages[pageNumber];
    if (!existing?.annotations?.length) return;
    persistDocState({
      ...current,
      pages: {
        ...current.pages,
        [pageNumber]: {
          ...existing,
          annotations: existing.annotations.slice(0, -1),
        },
      },
    });
  }, [pageNumber, persistDocState]);

  const handleClearAnnotations = useCallback(() => {
    const current = docStateRef.current;
    if (!current) return;
    const existing = current.pages[pageNumber];
    if (!existing?.annotations?.length && !existing?.textNotes?.length) return;
    persistDocState({
      ...current,
      pages: {
        ...current.pages,
        [pageNumber]: {
          ...existing,
          annotations: [],
          textNotes: [],
        },
      },
    });
  }, [pageNumber, persistDocState]);

  const handleAddTextNote = useCallback(
    (note: TextNoteAnnotation) => {
      const current = docStateRef.current;
      if (!current) return;
      const existing = current.pages[pageNumber] ?? emptyPageData(pageNumber);
      const prevNotes = existing.textNotes ?? [];
      persistDocState({
        ...current,
        pages: {
          ...current.pages,
          [pageNumber]: {
            ...existing,
            textNotes: [...prevNotes, note],
          },
        },
      });
    },
    [pageNumber, persistDocState]
  );

  const handleUpdateTextNote = useCallback(
    (id: string, patch: Partial<TextNoteAnnotation>) => {
      const current = docStateRef.current;
      if (!current) return;
      const existing = current.pages[pageNumber];
      if (!existing?.textNotes?.length) return;
      persistDocState({
        ...current,
        pages: {
          ...current.pages,
          [pageNumber]: {
            ...existing,
            textNotes: existing.textNotes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
          },
        },
      });
    },
    [pageNumber, persistDocState]
  );

  const handleDeleteTextNote = useCallback(
    (id: string) => {
      const current = docStateRef.current;
      if (!current) return;
      const existing = current.pages[pageNumber];
      if (!existing?.textNotes?.length) return;
      persistDocState({
        ...current,
        pages: {
          ...current.pages,
          [pageNumber]: {
            ...existing,
            textNotes: existing.textNotes.filter((n) => n.id !== id),
          },
        },
      });
    },
    [pageNumber, persistDocState]
  );

  // Auto-summarize current page with debounce so rapid page-flipping doesn't waste tokens
  useEffect(() => {
    if (!docState || !settings.autoSummarizePage) return;
    if (pagesText.length === 0) return;

    const docId = docState.docId;
    const key = `${docId}:${pageNumber}`;
    const existing = docState.pages[pageNumber];
    if (existing?.summary) {
      // Current page already summarized: prefetch next page if enabled (debounced)
      if (settings.prefetchNextPage) {
        const nextPage = pageNumber + 1;
        const nextKey = `${docId}:${nextPage}`;
        if (
          nextPage <= docState.pageCount &&
          !docState.pages[nextPage]?.summary &&
          !summarizingPages[nextKey] &&
          !autoAttemptedRef.current.has(nextKey)
        ) {
          const timer = window.setTimeout(() => {
            if (docStateRef.current?.docId !== docId) return;
            if (autoAttemptedRef.current.has(nextKey)) return;
            autoAttemptedRef.current.add(nextKey);
            runPageSummary(nextPage, true);
          }, 1500);
          return () => window.clearTimeout(timer);
        }
      }
      return;
    }

    if (summarizingPages[key] || autoAttemptedRef.current.has(key)) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (docStateRef.current?.docId !== docId) return;
      if (autoAttemptedRef.current.has(key)) return;
      autoAttemptedRef.current.add(key);
      runPageSummary(pageNumber, false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    docState,
    pageNumber,
    pagesText.length,
    settings.autoSummarizePage,
    settings.prefetchNextPage,
    summarizingPages,
    runPageSummary,
  ]);

  const handleAskQuestion = useCallback(
    async (question: string, images?: ChatImageAttachment[]) => {
      const currentDoc = docStateRef.current;
      if (!currentDoc) return;
      const targetPage = pageNumber;
      const existingPage = currentDoc.pages[targetPage] ?? emptyPageData(targetPage);

      const userMsg: ChatMessage = {
        id: `${Date.now()}-u`,
        role: 'user',
        content: question || '(이미지 질문)',
        images,
        createdAt: Date.now(),
      };

      const withUserMsg: DocumentStudyState = {
        ...currentDoc,
        pages: {
          ...currentDoc.pages,
          [targetPage]: {
            ...existingPage,
            messages: [...existingPage.messages, userMsg],
          },
        },
      };
      persistDocState(withUserMsg);

      const key = `${currentDoc.docId}:${targetPage}`;
      const requestId = `chat-${currentDoc.docId}-${targetPage}-${Date.now()}`;
      streamTargetsRef.current.set(requestId, {
        kind: 'chat',
        docId: currentDoc.docId,
        page: targetPage,
      });

      setChatLoadingPages((prev) => ({ ...prev, [key]: true }));
      setChatStreamByPage((prev) => ({ ...prev, [key]: '' }));
      setChatErrors((prev) => ({ ...prev, [key]: null }));

      const res = await window.pdfTeacher.askPageQuestion({
        requestId,
        docTitle: currentDoc.fileName,
        pageCount: currentDoc.pageCount,
        pageNumber: targetPage,
        documentOverview: currentDoc.documentOverview,
        currentPageText: pagesTextRef.current[targetPage - 1] ?? '',
        pageSummary: existingPage.summary,
        history: existingPage.messages,
        question,
        images,
        settings: settingsRef.current,
      });

      streamTargetsRef.current.delete(requestId);
      setChatLoadingPages((prev) => ({ ...prev, [key]: false }));
      setChatStreamByPage((prev) => ({ ...prev, [key]: '' }));

      if (!res.ok || !res.text) {
        setChatErrors((prev) => ({
          ...prev,
          [key]: res.error || '답변 생성에 실패했습니다.',
        }));
        return;
      }

      const assistantMsg: ChatMessage = {
        id: `${Date.now()}-a`,
        role: 'assistant',
        content: res.text,
        createdAt: Date.now(),
        modelLabel: res.modelLabel,
      };

      await updateDocumentById(currentDoc.docId, withUserMsg, (doc) => {
        const latestPage = doc.pages[targetPage] ?? emptyPageData(targetPage);
        return {
          ...doc,
          pages: {
            ...doc.pages,
            [targetPage]: {
              ...latestPage,
              messages: [...latestPage.messages, assistantMsg],
            },
          },
        };
      });
      void refreshAgyUsage();
    },
    [pageNumber, persistDocState, updateDocumentById, refreshAgyUsage]
  );

  const handleSnipCaptured = useCallback(async (dataUrl: string, fileName: string) => {
    try {
      const saved = await window.pdfTeacher.saveImageAttachment(dataUrl, fileName);
      setExternalDraft({ id: Date.now(), image: saved });
    } catch (err) {
      console.error('Failed to save snipped image:', err);
    }
  }, []);

  const handleGenerateQuiz = useCallback(
    async (scope: QuizScope, count: number) => {
      const currentDoc = docStateRef.current;
      if (!currentDoc) return;

      let scopeLabel = '';
      let sourceText = '';

      if (scope === 'current') {
        scopeLabel = `${pageNumber}쪽`;
        const summary = currentDoc.pages[pageNumber]?.summary || '';
        const raw = pagesTextRef.current[pageNumber - 1] || '';
        sourceText = `[${pageNumber}쪽 원문]\n${raw}\n\n[요약]\n${summary}`;
      } else if (scope === 'bookmarks') {
        const bm = [...(currentDoc.bookmarkedPages ?? [])].sort((a, b) => a - b);
        scopeLabel = `북마크한 페이지 (${bm.map((p) => `${p}쪽`).join(', ')})`;
        sourceText = bm
          .map((p) => {
            const raw = (pagesTextRef.current[p - 1] || '').slice(0, 2000);
            const sum = currentDoc.pages[p]?.summary || '';
            return `[${p}쪽]\n${sum || raw}`;
          })
          .join('\n\n')
          .slice(0, 16000);
      } else {
        scopeLabel = `문서 전체 (총 ${currentDoc.pageCount}쪽)`;
        sourceText =
          (currentDoc.documentOverview ? `[전체 개요]\n${currentDoc.documentOverview}\n\n` : '') +
          buildSampledDocumentText(pagesTextRef.current, 14000);
      }

      const requestId = `quiz-${Date.now()}`;
      streamTargetsRef.current.set(requestId, { kind: 'quiz' });

      setQuizLoading(true);
      setQuizError(null);
      setQuizText('');

      const res = await window.pdfTeacher.generateQuiz({
        requestId,
        docTitle: currentDoc.fileName,
        scopeLabel,
        sourceText,
        count,
        settings: settingsRef.current,
      });

      streamTargetsRef.current.delete(requestId);
      setQuizLoading(false);

      if (!res.ok || !res.text) {
        setQuizError(res.error || '퀴즈 생성에 실패했습니다.');
        return;
      }
      setQuizText(res.text);
    },
    [pageNumber]
  );

  const handleExportMarkdownFile = useCallback(async () => {
    const current = docStateRef.current;
    if (!current) return;
    const md = buildStudyNotesMarkdown(current);
    const defaultName = `${current.fileName.replace(/\.pdf$/i, '')}_notes.md`;
    const res = await window.pdfTeacher.exportMarkdown({ defaultFileName: defaultName, content: md });
    if (res.error) {
      window.alert(`마크다운 저장 실패:\n${res.error}`);
    }
  }, []);

  const handleCopyMarkdownNotes = useCallback(async () => {
    const current = docStateRef.current;
    if (!current) return;
    const md = buildStudyNotesMarkdown(current);
    await navigator.clipboard.writeText(md);
  }, []);

  const handleExportAnnotatedPdf = useCallback(async () => {
    const current = docStateRef.current;
    const rawBytes = rawPdfBytesRef.current;
    if (!current || !rawBytes) return;
    setExportingPdf(true);
    try {
      const annotatedBytes = await buildAnnotatedPdfBytes(rawBytes, current);
      const defaultName = `${current.fileName.replace(/\.pdf$/i, '')}_annotated.pdf`;
      const res = await window.pdfTeacher.exportPdf({
        defaultFileName: defaultName,
        data: annotatedBytes,
      });
      if (res.error) {
        window.alert(`필기 PDF 저장 실패 (다른 프로그램에서 열려 있는지 확인해주세요):\n${res.error}`);
      }
    } catch (err) {
      console.error('Annotated PDF export error:', err);
      window.alert(`필기 PDF 생성 중 오류가 발생했습니다:\n${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExportingPdf(false);
    }
  }, []);

  const handleClearPageChat = useCallback(() => {
    const current = docStateRef.current;
    if (!current) return;
    const existing = current.pages[pageNumber] ?? emptyPageData(pageNumber);
    persistDocState({
      ...current,
      pages: {
        ...current.pages,
        [pageNumber]: {
          ...existing,
          messages: [],
        },
      },
    });
  }, [pageNumber, persistDocState]);

  const openTabs = useMemo(() => {
    const itemMap = new Map(library.items.map((item) => [item.docId, item]));
    return library.openTabDocIds
      .map((id) => itemMap.get(id))
      .filter((item): item is LibraryItem => Boolean(item));
  }, [library.items, library.openTabDocIds]);

  const currentPageData = docState?.pages[pageNumber] ?? emptyPageData(pageNumber);
  const currentDocPageKey = docState ? `${docState.docId}:${pageNumber}` : '';
  const bookmarkedPages = docState?.bookmarkedPages ?? [];

  return (
    <div className="h-screen w-screen flex flex-col bg-[#161513] text-[#efe9de] overflow-clip">
      {/* Top Bar */}
      <ModelSelectorBar
        settings={settings}
        cliStatus={cliStatus}
        agyUsage={agyUsage}
        agyUsageLoading={agyUsageLoading}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onUpdateSettings={handleUpdateSettings}
        onRefreshUsage={() => void refreshAgyUsage()}
        onOpenSettings={() => {
          setSettingsOpen(true);
          refreshCliStatus(settings);
        }}
      />

      {/* Main Content */}
      <div className="flex-1 flex min-h-0 overflow-clip">
        {sidebarOpen && (
          <LibrarySidebar
            folders={library.folders}
            items={library.items}
            activeDocId={docState?.docId ?? null}
            onCreateFolder={handleCreateFolder}
            onRenameFolder={handleRenameFolder}
            onDeleteFolder={handleDeleteFolder}
            onToggleFolderCollapse={handleToggleFolderCollapse}
            onAddPdfsToFolder={handleAddPdfsToFolder}
            onDropPdfsToFolder={(files, folderId) => handleDropPdfFiles(files, folderId)}
            onOpenItem={handleSelectLibraryItem}
            onMoveItemToFolder={handleMoveItemToFolder}
            onRemoveItem={handleRemoveItem}
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-clip">
          <DocumentTabBar
            openTabs={openTabs}
            folders={library.folders}
            activeDocId={docState?.docId ?? null}
            onSelectTab={handleSelectLibraryItem}
            onCloseTab={handleCloseTab}
            onOpenNewPdf={handleOpenDialog}
          />

          <main ref={workspaceRef} className="flex-1 flex min-h-0 overflow-clip">
            {/* Left: PDF Viewer */}
            <div style={{ width: `${leftWidthPct}%` }} className="h-full min-w-0">
              <PdfViewer
                pdf={pdf}
                fileName={docState?.fileName ?? null}
                pageNumber={pageNumber}
                pageCount={docState?.pageCount ?? 0}
                pagesText={pagesText}
                outline={outline}
                bookmarkedPages={bookmarkedPages}
                annotations={currentPageData.annotations ?? []}
                textNotes={currentPageData.textNotes ?? []}
                rotation={currentPageData.rotation ?? 0}
                recentDocs={recentDocs}
                captureRef={captureCanvasRef}
                onPageChange={handlePageChange}
                onRotatePage={handleRotatePage}
                onToggleBookmark={handleToggleBookmark}
                onAddAnnotation={handleAddAnnotation}
                onEraseAnnotation={handleEraseAnnotation}
                onUndoAnnotation={handleUndoAnnotation}
                onClearAnnotations={handleClearAnnotations}
                onAddTextNote={handleAddTextNote}
                onUpdateTextNote={handleUpdateTextNote}
                onDeleteTextNote={handleDeleteTextNote}
                onAskSelection={(prompt) => handleAskQuestion(prompt)}
                onQuoteSelection={(text) => setExternalDraft({ id: Date.now(), text })}
                onSnipCaptured={handleSnipCaptured}
                onOpenDialog={handleOpenDialog}
                onOpenRecent={(fp) => handleOpenByPath(fp)}
                onDropFiles={(files) => handleDropPdfFiles(files)}
              />
            </div>

            {/* Draggable Split Resizer */}
            <div
              onMouseDown={() => {
                draggingSplitRef.current = true;
                document.body.style.cursor = 'col-resize';
                document.body.style.userSelect = 'none';
              }}
              className="w-px shrink-0 bg-[#efe9de]/[0.08] hover:bg-[#d49b54]/70 transition-colors cursor-col-resize"
              title="드래그하여 좌우 비율 조절"
            />

            {/* Right: AI Tutor Panel */}
            <div style={{ width: `${100 - leftWidthPct}%` }} className="h-full min-w-0">
              <TutorPanel
                hasDocument={Boolean(docState)}
                pageNumber={pageNumber}
                pageCount={docState?.pageCount ?? 0}
                allPages={docState?.pages ?? {}}
                extractProgress={extractProgress}
                documentOverview={docState?.documentOverview ?? null}
                overviewLoading={Boolean(docState && overviewLoadingByDoc[docState.docId])}
                overviewError={docState ? (overviewErrorsByDoc[docState.docId] ?? null) : null}
                pageData={currentPageData}
                summaryLoading={Boolean(summarizingPages[currentDocPageKey])}
                summaryStreamText={summaryStreamByPage[currentDocPageKey] ?? ''}
                summaryError={summaryErrors[currentDocPageKey] ?? null}
                chatLoading={Boolean(chatLoadingPages[currentDocPageKey])}
                chatStreamText={chatStreamByPage[currentDocPageKey] ?? ''}
                chatError={chatErrors[currentDocPageKey] ?? null}
                activeModelLabel={activeModelLabel}
                externalDraft={externalDraft}
                exportingPdf={exportingPdf}
                onCaptureCurrentPage={() => captureCanvasRef.current?.() ?? null}
                onJumpToPage={handlePageChange}
                onRegenerateOverview={() => {
                  if (docState && pagesText.length > 0) {
                    runOverviewGeneration(docState, pagesText);
                  }
                }}
                onSummarizePage={(useVision, detailed) =>
                  runPageSummary(pageNumber, false, Boolean(useVision), Boolean(detailed))
                }
                onAskQuestion={handleAskQuestion}
                onClearPageChat={handleClearPageChat}
                onOpenQuiz={() => setQuizOpen(true)}
                onExportMarkdownFile={handleExportMarkdownFile}
                onCopyMarkdownNotes={handleCopyMarkdownNotes}
                onExportAnnotatedPdf={handleExportAnnotatedPdf}
                onOpenSettings={() => {
                  setSettingsOpen(true);
                  refreshCliStatus(settings);
                }}
              />
            </div>
          </main>
        </div>
      </div>

      {/* Quiz Modal */}
      <QuizModal
        open={quizOpen}
        pageNumber={pageNumber}
        bookmarkCount={bookmarkedPages.length}
        quizText={quizText}
        quizLoading={quizLoading}
        quizError={quizError}
        activeModelLabel={activeModelLabel}
        onGenerate={handleGenerateQuiz}
        onClose={() => setQuizOpen(false)}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        cliStatus={cliStatus}
        checkingCli={checkingCli}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onRefreshCliStatus={() => refreshCliStatus(settings)}
      />
    </div>
  );
};

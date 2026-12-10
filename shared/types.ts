export type ProviderId =
  | 'agy-cli'
  | 'claude-cli'
  | 'codex-cli'
  | 'gemini-api'
  | 'anthropic-api'
  | 'openai-api';

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh';

export interface ModelPreset {
  id: string;
  providerGroup: 'agy' | 'claude' | 'codex' | 'gemini-api';
  name: string;
  badge: string;
  description: string;
  cliModel: string; // for agy-cli: base model prefix like 'gemini-4-neon'
  apiModel: string;
  supportedEfforts: EffortLevel[];
}

export interface ChatImageAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  filePath: string;
  dataUrl: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  images?: ChatImageAttachment[];
  createdAt: number;
  modelLabel?: string;
}

export interface AnnotationPoint {
  x: number; // normalized 0..1 relative to page width
  y: number; // normalized 0..1 relative to page height
}

export interface AnnotationStroke {
  id: string;
  tool: 'highlighter' | 'pen';
  color: string;
  size: number; // relative to page width (e.g. 0.003 for pen, 0.022 for highlighter)
  opacity: number;
  points: AnnotationPoint[];
}

export interface TextNoteAnnotation {
  id: string;
  x: number; // normalized 0..1 relative to page width
  y: number; // normalized 0..1 relative to page height
  text: string;
  color: string;
  fontSize: number; // relative to page width (e.g. 0.016, 0.022, 0.03)
}

export interface PageStudyData {
  pageNumber: number;
  summary: string | null;
  summaryModel?: string;
  summaryUpdatedAt?: number;
  messages: ChatMessage[];
  annotations?: AnnotationStroke[];
  textNotes?: TextNoteAnnotation[];
  rotation?: number;
}

export interface DocumentStudyState {
  docId: string;
  filePath: string;
  fileName: string;
  pageCount: number;
  lastPage: number;
  lastOpenedAt: number;
  documentOverview: string | null;
  documentOverviewModel?: string;
  bookmarkedPages?: number[];
  pages: Record<number, PageStudyData>;
}

export interface RecentDocument {
  docId: string;
  filePath: string;
  fileName: string;
  pageCount: number;
  lastPage: number;
  lastOpenedAt: number;
}

export interface LibraryFolder {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  collapsed?: boolean;
}

export interface LibraryItem {
  docId: string;
  filePath: string;
  fileName: string;
  folderId: string | null;
  pageCount: number;
  lastPage: number;
  lastOpenedAt: number;
}

export interface LibraryState {
  folders: LibraryFolder[];
  items: LibraryItem[];
  openTabDocIds: string[];
  activeDocId: string | null;
}

export interface SelectedPdfFile {
  filePath: string;
  fileName: string;
}

export interface AppSettings {
  provider: ProviderId;
  modelId: string;
  customModelOverride: string;
  effort: EffortLevel;
  autoSummarizePage: boolean;
  prefetchNextPage: boolean;
  summaryModelId: string; // '' means same as main selected model
  summaryEffort: EffortLevel;
  economySummaryMode?: boolean;
  anthropicApiKey: string;
  geminiApiKey: string;
  openaiApiKey: string;
  agyCliPath: string;
  claudeCliPath: string;
  codexCliPath: string;
}

export interface CliStatus {
  agy: {
    installed: boolean;
    path: string | null;
    version: string | null;
  };
  claude: {
    installed: boolean;
    path: string | null;
    version: string | null;
  };
  codex: {
    installed: boolean;
    path: string | null;
    version: string | null;
  };
}

export interface StreamChunkPayload {
  requestId: string;
  delta: string;
  accumulated: string;
}

export interface GenerateOverviewRequest {
  requestId?: string;
  docTitle: string;
  pageCount: number;
  sampledText: string;
  settings: AppSettings;
}

export interface SummarizePageRequest {
  requestId?: string;
  docTitle: string;
  pageCount: number;
  pageNumber: number;
  documentOverview: string | null;
  prevPageText: string;
  currentPageText: string;
  nextPageText: string;
  pageImage?: ChatImageAttachment;
  detailed?: boolean;
  settings: AppSettings;
}

export interface AskPageQuestionRequest {
  requestId?: string;
  docTitle: string;
  pageCount: number;
  pageNumber: number;
  documentOverview: string | null;
  currentPageText: string;
  pageSummary: string | null;
  history: ChatMessage[];
  question: string;
  images?: ChatImageAttachment[];
  settings: AppSettings;
}

export interface GenerateQuizRequest {
  requestId?: string;
  docTitle: string;
  scopeLabel: string;
  sourceText: string;
  count: number;
  settings: AppSettings;
}

export interface ExportMarkdownRequest {
  defaultFileName: string;
  content: string;
}

export interface ExportMarkdownResult {
  canceled: boolean;
  filePath?: string;
  error?: string;
}

export interface ExportPdfRequest {
  defaultFileName: string;
  data: Uint8Array;
}

export interface ExportPdfResult {
  canceled: boolean;
  filePath?: string;
  error?: string;
}

export interface AiResponse {
  ok: boolean;
  text?: string;
  modelLabel?: string;
  error?: string;
}

export interface OpenPdfResult {
  canceled: boolean;
  notFound?: boolean;
  error?: string;
  filePath?: string;
  fileName?: string;
  data?: Uint8Array;
}

export interface AgyQuotaBucket {
  id: string;
  name: string;
  window: '5h' | 'weekly' | string;
  remainingFraction: number;
  resetTime?: string;
  description?: string;
}

export interface AgyQuotaGroup {
  name: string;
  description?: string;
  buckets: AgyQuotaBucket[];
}

export interface AgyUsageResult {
  ok: boolean;
  source?: 'agy-cli' | 'claude-cli';
  groups: AgyQuotaGroup[];
  fetchedAt: number;
  error?: string;
}

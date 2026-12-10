import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AgyUsageResult,
  AiResponse,
  AppSettings,
  AskPageQuestionRequest,
  ChatImageAttachment,
  CliStatus,
  DocumentStudyState,
  ExportMarkdownRequest,
  ExportMarkdownResult,
  ExportPdfRequest,
  ExportPdfResult,
  GenerateOverviewRequest,
  GenerateQuizRequest,
  LibraryState,
  OpenPdfResult,
  RecentDocument,
  SelectedPdfFile,
  StreamChunkPayload,
  SummarizePageRequest,
} from '../shared/types';

export interface PdfTeacherApi {
  platform: string;
  openPdfDialog: () => Promise<OpenPdfResult>;
  selectPdfsDialog: () => Promise<SelectedPdfFile[]>;
  readPdfByPath: (filePath: string) => Promise<OpenPdfResult>;
  getPathForFile: (file: File) => string;
  exportMarkdown: (req: ExportMarkdownRequest) => Promise<ExportMarkdownResult>;
  exportPdf: (req: ExportPdfRequest) => Promise<ExportPdfResult>;
  createDocId: (filePath: string) => Promise<string>;
  loadSettings: () => Promise<AppSettings>;
  saveSettings: (settings: AppSettings) => Promise<AppSettings>;
  loadRecentDocuments: () => Promise<RecentDocument[]>;
  loadLibrary: () => Promise<LibraryState>;
  saveLibrary: (library: LibraryState) => Promise<void>;
  saveImageAttachment: (dataUrl: string, fileName?: string) => Promise<ChatImageAttachment>;
  loadDocumentState: (docId: string) => Promise<DocumentStudyState | null>;
  saveDocumentState: (state: DocumentStudyState) => Promise<void>;
  checkCliStatus: (settings: AppSettings) => Promise<CliStatus>;
  getAgyUsage: (settings: AppSettings) => Promise<AgyUsageResult>;
  generateOverview: (req: GenerateOverviewRequest) => Promise<AiResponse>;
  summarizePage: (req: SummarizePageRequest) => Promise<AiResponse>;
  askPageQuestion: (req: AskPageQuestionRequest) => Promise<AiResponse>;
  generateQuiz: (req: GenerateQuizRequest) => Promise<AiResponse>;
  onAiStreamChunk: (callback: (payload: StreamChunkPayload) => void) => () => void;
}

const api: PdfTeacherApi = {
  platform: process.platform,
  openPdfDialog: () => ipcRenderer.invoke('dialog:openPdf'),
  selectPdfsDialog: () => ipcRenderer.invoke('dialog:selectPdfs'),
  readPdfByPath: (filePath) => ipcRenderer.invoke('file:readPdf', filePath),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  exportMarkdown: (req) => ipcRenderer.invoke('dialog:exportMarkdown', req),
  exportPdf: (req) => ipcRenderer.invoke('dialog:exportPdf', req),
  createDocId: (filePath) => ipcRenderer.invoke('storage:createDocId', filePath),
  loadSettings: () => ipcRenderer.invoke('storage:loadSettings'),
  saveSettings: (settings) => ipcRenderer.invoke('storage:saveSettings', settings),
  loadRecentDocuments: () => ipcRenderer.invoke('storage:loadRecent'),
  loadLibrary: () => ipcRenderer.invoke('storage:loadLibrary'),
  saveLibrary: (library) => ipcRenderer.invoke('storage:saveLibrary', library),
  saveImageAttachment: (dataUrl, fileName) =>
    ipcRenderer.invoke('storage:saveImageAttachment', dataUrl, fileName),
  loadDocumentState: (docId) => ipcRenderer.invoke('storage:loadDoc', docId),
  saveDocumentState: (state) => ipcRenderer.invoke('storage:saveDoc', state),
  checkCliStatus: (settings) => ipcRenderer.invoke('ai:checkCliStatus', settings),
  getAgyUsage: (settings) => ipcRenderer.invoke('ai:getAgyUsage', settings),
  generateOverview: (req) => ipcRenderer.invoke('ai:generateOverview', req),
  summarizePage: (req) => ipcRenderer.invoke('ai:summarizePage', req),
  askPageQuestion: (req) => ipcRenderer.invoke('ai:askPageQuestion', req),
  generateQuiz: (req) => ipcRenderer.invoke('ai:generateQuiz', req),
  onAiStreamChunk: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: StreamChunkPayload) => {
      callback(payload);
    };
    ipcRenderer.on('ai:streamChunk', listener);
    return () => {
      ipcRenderer.removeListener('ai:streamChunk', listener);
    };
  },
};

contextBridge.exposeInMainWorld('pdfTeacher', api);

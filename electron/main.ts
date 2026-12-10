import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  askPageQuestion,
  checkCliStatus,
  fetchAgyUsage,
  generateDocumentOverview,
  generateQuiz,
  summarizePage,
} from './aiService';
import {
  createDocId,
  loadDocumentState,
  loadLibraryState,
  loadRecentDocuments,
  loadSettings,
  saveDocumentState,
  saveImageAttachment,
  saveLibraryState,
  saveSettings,
} from './storage';
import type {
  AppSettings,
  AskPageQuestionRequest,
  DocumentStudyState,
  ExportMarkdownRequest,
  ExportMarkdownResult,
  ExportPdfRequest,
  ExportPdfResult,
  GenerateOverviewRequest,
  GenerateQuizRequest,
  LibraryState,
  OpenPdfResult,
  SelectedPdfFile,
  SummarizePageRequest,
} from '../shared/types';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    title: 'PDF Teacher',
    backgroundColor: '#09090b',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const isDev = !app.isPackaged && process.env.NODE_ENV !== 'production';

  if (isDev && process.env.ELECTRON_START_MODE === 'dev') {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Keep app chrome at 100% so trackpad pinch zooms only the PDF canvas cleanly
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow?.webContents.setVisualZoomLevelLimits(1, 1);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('dialog:openPdf', async (): Promise<OpenPdfResult> => {
    const result = await dialog.showOpenDialog({
      title: '공부할 PDF 파일 선택',
      properties: ['openFile'],
      filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }

    const filePath = result.filePaths[0];
    try {
      const buffer = fs.readFileSync(filePath);
      return {
        canceled: false,
        filePath,
        fileName: path.basename(filePath),
        data: new Uint8Array(buffer),
      };
    } catch (err) {
      return {
        canceled: true,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('dialog:selectPdfs', async (): Promise<SelectedPdfFile[]> => {
    const result = await dialog.showOpenDialog({
      title: '폴더에 추가할 PDF 파일 선택 (여러 개 가능)',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }

    return result.filePaths.map((fp) => ({
      filePath: fp,
      fileName: path.basename(fp),
    }));
  });

  ipcMain.handle('file:readPdf', async (_event, filePath: string): Promise<OpenPdfResult> => {
    if (!filePath || !fs.existsSync(filePath)) {
      return { canceled: true, notFound: true };
    }
    try {
      const buffer = fs.readFileSync(filePath);
      return {
        canceled: false,
        filePath,
        fileName: path.basename(filePath),
        data: new Uint8Array(buffer),
      };
    } catch (err) {
      return {
        canceled: true,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle('storage:createDocId', (_event, filePath: string) => createDocId(filePath));
  ipcMain.handle('storage:loadSettings', () => loadSettings());
  ipcMain.handle('storage:saveSettings', (_event, settings: AppSettings) => saveSettings(settings));
  ipcMain.handle('storage:loadRecent', () => loadRecentDocuments());
  ipcMain.handle('storage:loadLibrary', () => loadLibraryState());
  ipcMain.handle('storage:saveLibrary', (_event, library: LibraryState) => {
    saveLibraryState(library);
  });
  ipcMain.handle(
    'storage:saveImageAttachment',
    (_event, dataUrl: string, fileName?: string) => saveImageAttachment(dataUrl, fileName)
  );
  ipcMain.handle('storage:loadDoc', (_event, docId: string) => loadDocumentState(docId));
  ipcMain.handle('storage:saveDoc', (_event, state: DocumentStudyState) => {
    saveDocumentState(state);
  });

  ipcMain.handle(
    'dialog:exportMarkdown',
    async (_event, req: ExportMarkdownRequest): Promise<ExportMarkdownResult> => {
      const result = await dialog.showSaveDialog({
        title: '공부 노트 마크다운(.md)으로 저장',
        defaultPath: req.defaultFileName,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }
      try {
        fs.writeFileSync(result.filePath, req.content, 'utf-8');
        return { canceled: false, filePath: result.filePath };
      } catch (err) {
        return {
          canceled: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle(
    'dialog:exportPdf',
    async (_event, req: ExportPdfRequest): Promise<ExportPdfResult> => {
      const result = await dialog.showSaveDialog({
        title: '필기가 포함된 PDF 파일로 저장',
        defaultPath: req.defaultFileName,
        filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
      });
      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }
      try {
        fs.writeFileSync(result.filePath, Buffer.from(req.data));
        return { canceled: false, filePath: result.filePath };
      } catch (err) {
        return {
          canceled: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  const makeStreamer = (event: Electron.IpcMainInvokeEvent, requestId?: string) => {
    if (!requestId) return undefined;
    return (delta: string, accumulated: string) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('ai:streamChunk', { requestId, delta, accumulated });
      }
    };
  };

  ipcMain.handle('ai:checkCliStatus', (_event, settings: AppSettings) => checkCliStatus(settings));
  ipcMain.handle('ai:getAgyUsage', (_event, settings: AppSettings) => fetchAgyUsage(settings));
  ipcMain.handle('ai:generateOverview', (event, req: GenerateOverviewRequest) =>
    generateDocumentOverview(req, makeStreamer(event, req.requestId))
  );
  ipcMain.handle('ai:summarizePage', (event, req: SummarizePageRequest) =>
    summarizePage(req, makeStreamer(event, req.requestId))
  );
  ipcMain.handle('ai:askPageQuestion', (event, req: AskPageQuestionRequest) =>
    askPageQuestion(req, makeStreamer(event, req.requestId))
  );
  ipcMain.handle('ai:generateQuiz', (event, req: GenerateQuizRequest) =>
    generateQuiz(req, makeStreamer(event, req.requestId))
  );
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

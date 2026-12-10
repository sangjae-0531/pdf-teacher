import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/models';
import type {
  AppSettings,
  ChatImageAttachment,
  DocumentStudyState,
  LibraryState,
  RecentDocument,
} from '../shared/types';

function getDataDir(): string {
  const dir = path.join(app.getPath('userData'), 'pdf-teacher-data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getDocsDir(): string {
  const dir = path.join(getDataDir(), 'docs');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function createDocId(filePath: string): string {
  return crypto.createHash('sha256').update(filePath).digest('hex').slice(0, 16);
}

export function loadSettings(): AppSettings {
  const file = path.join(getDataDir(), 'settings.json');
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      const merged = { ...DEFAULT_SETTINGS, ...parsed } as AppSettings;
      // Migrate legacy gemini-cli settings to agy-cli
      if ((merged.provider as string) === 'gemini-cli') {
        merged.provider = 'agy-cli';
        merged.modelId = 'agy-gemini-neon';
      }
      return merged;
    }
  } catch {
    // ignore corrupted file
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(settings: AppSettings): AppSettings {
  const file = path.join(getDataDir(), 'settings.json');
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  fs.writeFileSync(file, JSON.stringify(merged, null, 2), 'utf-8');
  return merged;
}

export function loadRecentDocuments(): RecentDocument[] {
  const file = path.join(getDataDir(), 'recent.json');
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (Array.isArray(parsed)) {
        return parsed.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).slice(0, 20);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function upsertRecentDocument(doc: RecentDocument): RecentDocument[] {
  const list = loadRecentDocuments().filter((item) => item.docId !== doc.docId);
  list.unshift(doc);
  const trimmed = list.slice(0, 20);
  const file = path.join(getDataDir(), 'recent.json');
  fs.writeFileSync(file, JSON.stringify(trimmed, null, 2), 'utf-8');
  return trimmed;
}

export function loadDocumentState(docId: string): DocumentStudyState | null {
  const file = path.join(getDocsDir(), `${docId}.json`);
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf-8')) as DocumentStudyState;
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveDocumentState(state: DocumentStudyState): void {
  const file = path.join(getDocsDir(), `${state.docId}.json`);
  fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf-8');
  upsertRecentDocument({
    docId: state.docId,
    filePath: state.filePath,
    fileName: state.fileName,
    pageCount: state.pageCount,
    lastPage: state.lastPage,
    lastOpenedAt: state.lastOpenedAt,
  });
}

export function loadLibraryState(): LibraryState {
  const file = path.join(getDataDir(), 'library.json');
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<LibraryState>;
      return {
        folders: Array.isArray(parsed.folders) ? parsed.folders : [],
        items: Array.isArray(parsed.items) ? parsed.items : [],
        openTabDocIds: Array.isArray(parsed.openTabDocIds) ? parsed.openTabDocIds : [],
        activeDocId: parsed.activeDocId ?? null,
      };
    }
  } catch {
    // ignore
  }

  // Migrate existing recent documents on first load
  const recents = loadRecentDocuments();
  return {
    folders: [],
    items: recents.map((r) => ({
      ...r,
      folderId: null,
    })),
    openTabDocIds: [],
    activeDocId: null,
  };
}

export function saveLibraryState(library: LibraryState): void {
  const file = path.join(getDataDir(), 'library.json');
  fs.writeFileSync(file, JSON.stringify(library, null, 2), 'utf-8');
}

export function getAttachmentsDir(): string {
  const dir = path.join(getDataDir(), 'attachments');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function saveImageAttachment(
  dataUrl: string,
  fileName?: string
): ChatImageAttachment {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('지원하지 않는 이미지 형식입니다.');
  }
  const mimeType = match[1];
  const base64Data = match[2];
  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg')
    ? 'jpg'
    : mimeType.includes('webp')
      ? 'webp'
      : 'png';

  const id = `img-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const safeName = fileName && fileName.trim() ? fileName.trim() : `${id}.${ext}`;
  const filePath = path.join(getAttachmentsDir(), `${id}.${ext}`);
  fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));

  return {
    id,
    fileName: safeName,
    mimeType,
    filePath,
    dataUrl,
  };
}

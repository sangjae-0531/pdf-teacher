/// <reference types="vite/client" />
import type { PdfTeacherApi } from '../electron/preload';

declare global {
  interface Window {
    pdfTeacher: PdfTeacherApi;
  }
}

export {};

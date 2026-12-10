import React from 'react';
import { FileText, Plus, X } from 'lucide-react';
import type { LibraryFolder, LibraryItem } from '../../shared/types';

interface DocumentTabBarProps {
  openTabs: LibraryItem[];
  folders: LibraryFolder[];
  activeDocId: string | null;
  onSelectTab: (item: LibraryItem) => void;
  onCloseTab: (docId: string) => void;
  onOpenNewPdf: () => void;
}

const DOT_BG: Record<string, string> = {
  indigo: 'bg-[#7c98c9]',
  emerald: 'bg-[#4cc38a]',
  amber: 'bg-[#d49b54]',
  rose: 'bg-[#d47a7a]',
  sky: 'bg-[#6ba8c9]',
  violet: 'bg-[#a68ec9]',
};

export const DocumentTabBar: React.FC<DocumentTabBarProps> = ({
  openTabs,
  folders,
  activeDocId,
  onSelectTab,
  onCloseTab,
  onOpenNewPdf,
}) => {
  if (openTabs.length === 0) return null;

  return (
    <div className="h-9 shrink-0 bg-[#12110f] border-b border-[#efe9de]/[0.08] flex items-center overflow-x-auto select-none">
      <div className="flex items-center h-full min-w-0">
        {openTabs.map((item) => {
          const isActive = item.docId === activeDocId;
          const folder = item.folderId ? folders.find((f) => f.id === item.folderId) : null;
          const displayName = item.fileName.replace(/\.pdf$/i, '');

          return (
            <div
              key={item.docId}
              onClick={() => onSelectTab(item)}
              title={`${folder ? `[${folder.name}] ` : ''}${item.fileName}`}
              className={`group h-full max-w-[220px] px-3 flex items-center gap-2 border-r border-[#efe9de]/[0.07] cursor-pointer transition-colors shrink-0 ${
                isActive
                  ? 'bg-[#1c1a18] text-[#efe9de] border-t-2 border-t-[#d49b54]'
                  : 'bg-[#12110f] text-[#8a847a] hover:bg-[#1c1a18]/60 hover:text-[#efe9de] border-t-2 border-t-transparent'
              }`}
            >
              {folder ? (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_BG[folder.color] || 'bg-[#d49b54]'}`}
                />
              ) : (
                <FileText className="w-3.5 h-3.5 shrink-0 text-[#7c766d]" strokeWidth={1.6} />
              )}
              <span className="text-xs font-medium truncate">{displayName}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(item.docId);
                }}
                className="p-0.5 rounded hover:bg-[#efe9de]/[0.08] text-[#7c766d] hover:text-[#efe9de] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                title="탭 닫기"
              >
                <X className="w-3 h-3" strokeWidth={1.6} />
              </button>
            </div>
          );
        })}

        <button
          onClick={onOpenNewPdf}
          className="h-full px-3 flex items-center justify-center text-[#7c766d] hover:text-[#efe9de] hover:bg-[#1c1a18]/60 transition-colors cursor-pointer shrink-0"
          title="새 PDF 열기"
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={1.6} />
        </button>
      </div>
    </div>
  );
};

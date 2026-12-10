import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import type { LibraryFolder, LibraryItem } from '../../shared/types';

interface LibrarySidebarProps {
  folders: LibraryFolder[];
  items: LibraryItem[];
  activeDocId: string | null;
  onCreateFolder: (name: string) => void;
  onRenameFolder: (folderId: string, name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onToggleFolderCollapse: (folderId: string) => void;
  onAddPdfsToFolder: (folderId: string | null) => void;
  onDropPdfsToFolder: (files: FileList | File[], folderId: string | null) => void;
  onOpenItem: (item: LibraryItem) => void;
  onMoveItemToFolder: (docId: string, folderId: string | null) => void;
  onRemoveItem: (docId: string) => void;
}

const COLOR_DOT: Record<string, string> = {
  indigo: 'bg-[#7c98c9]',
  emerald: 'bg-[#4cc38a]',
  amber: 'bg-[#d49b54]',
  rose: 'bg-[#d47a7a]',
  sky: 'bg-[#6ba8c9]',
  violet: 'bg-[#a68ec9]',
};

export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  folders,
  items,
  activeDocId,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onToggleFolderCollapse,
  onAddPdfsToFolder,
  onDropPdfsToFolder,
  onOpenItem,
  onMoveItemToFolder,
  onRemoveItem,
}) => {
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [movingDocId, setMovingDocId] = useState<string | null>(null);
  // '__sidebar__' for general sidebar/uncategorized drop, or folder.id for a specific folder
  const [dragTargetId, setDragTargetId] = useState<string | null>(null);

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes('Files');

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (trimmed) {
      onCreateFolder(trimmed);
    }
    setNewFolderName('');
    setCreatingFolder(false);
  };

  const handleRenameSubmit = (e: React.FormEvent, folderId: string) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (trimmed) {
      onRenameFolder(folderId, trimmed);
    }
    setRenamingFolderId(null);
  };

  const renderItemRow = (item: LibraryItem, indented: boolean) => {
    const isActive = item.docId === activeDocId;
    const isMoving = movingDocId === item.docId;
    const displayName = item.fileName.replace(/\.pdf$/i, '');

    return (
      <div key={item.docId} className="relative">
        <div
          onClick={() => onOpenItem(item)}
          className={`group relative h-8 flex items-center gap-2 pr-2 rounded-lg text-[13px] cursor-pointer transition-colors ${
            indented ? 'pl-7' : 'pl-2.5'
          } ${
            isActive
              ? 'bg-[#262421] text-[#efe9de] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              : 'text-[#aaa398] hover:bg-[#1c1a18] hover:text-[#efe9de]'
          }`}
          title={item.fileName}
        >
          {isActive && (
            <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-[#d49b54]" />
          )}
          <FileText
            className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#d49b54]' : 'text-[#7c766d]'}`}
            strokeWidth={1.6}
          />
          <span className="truncate flex-1">{displayName}</span>

          {item.pageCount > 0 && (
            <span className="text-[11px] font-mono text-[#7c766d] group-hover:hidden shrink-0 tabular-nums">
              {item.lastPage}/{item.pageCount}
            </span>
          )}

          {/* Hover actions */}
          <div
            className="hidden group-hover:flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {folders.length > 0 && (
              <button
                onClick={() => setMovingDocId(isMoving ? null : item.docId)}
                className="p-1 rounded hover:bg-[#efe9de]/[0.08] text-[#8a847a] hover:text-[#efe9de] cursor-pointer"
                title="폴더 이동"
              >
                <FolderInput className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            )}
            <button
              onClick={() => onRemoveItem(item.docId)}
              className="p-1 rounded hover:bg-[#efe9de]/[0.08] text-[#8a847a] hover:text-[#e5484d] cursor-pointer"
              title="목록에서 제거 (원본 파일은 유지됨)"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Inline folder picker popover */}
        {isMoving && (
          <div
            className="mt-1 mb-1.5 mx-2 p-1.5 rounded-lg bg-[#1c1a18] border border-[#efe9de]/[0.12] shadow-lg space-y-0.5 z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-2 py-1 text-[11px] text-[#7c766d] font-medium">
              이동할 과목 선택
            </div>
            <button
              onClick={() => {
                onMoveItemToFolder(item.docId, null);
                setMovingDocId(null);
              }}
              className={`w-full text-left px-2 py-1 rounded text-xs cursor-pointer ${
                item.folderId === null
                  ? 'bg-[#262421] text-[#efe9de]'
                  : 'text-[#aaa398] hover:bg-[#262421] hover:text-[#efe9de]'
              }`}
            >
              미분류
            </button>
            {folders.map((f) => (
              <button
                key={f.id}
                onClick={() => {
                  onMoveItemToFolder(item.docId, f.id);
                  setMovingDocId(null);
                }}
                className={`w-full text-left px-2 py-1 rounded text-xs truncate cursor-pointer ${
                  item.folderId === f.id
                    ? 'bg-[#262421] text-[#efe9de]'
                    : 'text-[#aaa398] hover:bg-[#262421] hover:text-[#efe9de]'
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const uncategorizedItems = items.filter(
    (item) => !item.folderId || !folders.some((f) => f.id === item.folderId)
  );

  return (
    <aside
      className={`w-60 shrink-0 h-full flex flex-col bg-[#12110f] border-r border-[#efe9de]/[0.08] select-none transition-colors ${
        dragTargetId === '__sidebar__' ? 'bg-[#d49b54]/[0.06] ring-1 ring-inset ring-[#d49b54]/60' : ''
      }`}
      onDragOver={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        if (dragTargetId !== '__sidebar__') setDragTargetId('__sidebar__');
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDragTargetId(null);
        }
      }}
      onDrop={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        setDragTargetId(null);
        if (e.dataTransfer.files?.length) {
          onDropPdfsToFolder(e.dataTransfer.files, null);
        }
      }}
    >
      {/* Sidebar Header */}
      <div className="h-10 shrink-0 px-3 border-b border-[#efe9de]/[0.08] flex items-center justify-between">
        <span className="text-xs font-medium text-[#8a847a]">
          과목 및 문서
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              setCreatingFolder(true);
              setNewFolderName('');
            }}
            className="p-1 rounded-md hover:bg-[#1c1a18] text-[#8a847a] hover:text-[#efe9de] transition-colors cursor-pointer"
            title="새 과목 폴더 만들기"
          >
            <FolderPlus className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
          <button
            onClick={() => onAddPdfsToFolder(null)}
            className="p-1 rounded-md hover:bg-[#1c1a18] text-[#8a847a] hover:text-[#efe9de] transition-colors cursor-pointer"
            title="PDF 파일 추가"
          >
            <FilePlus2 className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* Tree Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* New Folder Inline Input */}
        {creatingFolder && (
          <form onSubmit={handleCreateSubmit}>
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onBlur={() => {
                if (!newFolderName.trim()) setCreatingFolder(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreatingFolder(false);
                  setNewFolderName('');
                }
              }}
              placeholder="과목 이름 입력 후 Enter"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#1c1a18] border border-[#d49b54]/60 text-xs text-[#efe9de] placeholder-[#7c766d] focus:outline-none"
            />
          </form>
        )}

        {/* Folders */}
        {folders.map((folder: LibraryFolder) => {
          const folderItems = items.filter((item) => item.folderId === folder.id);
          const isCollapsed = Boolean(folder.collapsed);
          const dotColor = COLOR_DOT[folder.color] || 'bg-[#d49b54]';

          return (
            <div
              key={folder.id}
              className={`space-y-0.5 rounded-lg transition-colors ${
                dragTargetId === folder.id
                  ? 'bg-[#d49b54]/[0.1] ring-1 ring-[#d49b54]/60'
                  : ''
              }`}
              onDragOver={(e) => {
                if (!hasDraggedFiles(e)) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'copy';
                if (dragTargetId !== folder.id) setDragTargetId(folder.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragTargetId((prev) => (prev === folder.id ? null : prev));
                }
              }}
              onDrop={(e) => {
                if (!hasDraggedFiles(e)) return;
                e.preventDefault();
                e.stopPropagation();
                setDragTargetId(null);
                if (e.dataTransfer.files?.length) {
                  onDropPdfsToFolder(e.dataTransfer.files, folder.id);
                }
              }}
            >
              {/* Folder Header Row */}
              <div className="group h-8 flex items-center gap-1.5 px-1.5 rounded-lg hover:bg-[#1c1a18] transition-colors">
                <button
                  onClick={() => onToggleFolderCollapse(folder.id)}
                  className="p-0.5 text-[#7c766d] hover:text-[#efe9de] cursor-pointer shrink-0"
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.6} />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.6} />
                  )}
                </button>

                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                {isCollapsed ? (
                  <Folder className="w-3.5 h-3.5 shrink-0 text-[#8a847a]" strokeWidth={1.6} />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#aaa398]" strokeWidth={1.6} />
                )}

                {renamingFolderId === folder.id ? (
                  <form
                    onSubmit={(e) => handleRenameSubmit(e, folder.id)}
                    className="flex-1 min-w-0"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={(e) => handleRenameSubmit(e, folder.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setRenamingFolderId(null);
                      }}
                      className="w-full px-1.5 py-0.5 rounded bg-[#262421] border border-[#d49b54]/60 text-xs text-[#efe9de] focus:outline-none"
                    />
                  </form>
                ) : (
                  <button
                    onClick={() => onToggleFolderCollapse(folder.id)}
                    className="flex-1 min-w-0 text-left text-[13px] font-medium text-[#efe9de] truncate cursor-pointer"
                  >
                    {folder.name}
                  </button>
                )}

                <span className="text-[11px] font-mono text-[#7c766d] group-hover:hidden shrink-0 pr-0.5 tabular-nums">
                  {folderItems.length}
                </span>

                {/* Folder Hover Actions */}
                <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() => onAddPdfsToFolder(folder.id)}
                    className="p-1 rounded hover:bg-[#262421] text-[#8a847a] hover:text-[#efe9de] cursor-pointer"
                    title="이 과목에 PDF 추가"
                  >
                    <FilePlus2 className="w-3 h-3" strokeWidth={1.6} />
                  </button>
                  <button
                    onClick={() => {
                      setRenamingFolderId(folder.id);
                      setRenameValue(folder.name);
                    }}
                    className="p-1 rounded hover:bg-[#262421] text-[#8a847a] hover:text-[#efe9de] cursor-pointer"
                    title="폴더 이름 변경"
                  >
                    <Pencil className="w-3 h-3" strokeWidth={1.6} />
                  </button>
                  <button
                    onClick={() => onDeleteFolder(folder.id)}
                    className="p-1 rounded hover:bg-[#262421] text-[#8a847a] hover:text-[#e5484d] cursor-pointer"
                    title="폴더 삭제"
                  >
                    <Trash2 className="w-3 h-3" strokeWidth={1.6} />
                  </button>
                </div>
              </div>

              {/* Folder Children */}
              {!isCollapsed && (
                <div className="space-y-0.5">
                  {folderItems.length === 0 ? (
                    <button
                      onClick={() => onAddPdfsToFolder(folder.id)}
                      className="w-full h-8 pl-7 pr-2 text-left text-xs text-[#7c766d] hover:text-[#aaa398] cursor-pointer"
                    >
                      PDF 추가
                    </button>
                  ) : (
                    folderItems.map((item) => renderItemRow(item, true))
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Uncategorized Section */}
        <div className="pt-2 space-y-1.5">
          <div className="px-2 flex items-center justify-between text-xs font-medium text-[#7c766d]">
            <span>{folders.length > 0 ? '미분류 문서' : '문서 목록'}</span>
            <span className="font-mono tabular-nums">{uncategorizedItems.length}</span>
          </div>
          {uncategorizedItems.length === 0 ? (
            <div className="px-3 py-4 text-center rounded-lg border border-dashed border-[#efe9de]/[0.08] space-y-2">
              <p className="text-xs text-[#7c766d] leading-relaxed">
                PDF를 끌어다 놓거나 과목 폴더를 만들어 정리하세요.
              </p>
              <button
                onClick={() => {
                  setCreatingFolder(true);
                  setNewFolderName('');
                }}
                className="text-xs text-[#d49b54] hover:text-[#e0ab66] transition-colors cursor-pointer"
              >
                과목 폴더 만들기
              </button>
            </div>
          ) : (
            <div className="space-y-0.5">
              {uncategorizedItems.map((item) => renderItemRow(item, false))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};

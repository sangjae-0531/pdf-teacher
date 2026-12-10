import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, X } from 'lucide-react';
import type { TextNoteAnnotation } from '../../shared/types';
import type { AnnotationTool } from './AnnotationLayer';

interface TextNoteLayerProps {
  notes: TextNoteAnnotation[];
  tool: AnnotationTool;
  color: string;
  fontSize: number; // relative to page width
  width: number;
  height: number;
  onAddNote: (note: TextNoteAnnotation) => void;
  onUpdateNote: (id: string, patch: Partial<TextNoteAnnotation>) => void;
  onDeleteNote: (id: string) => void;
}

export const TextNoteLayer: React.FC<TextNoteLayerProps> = ({
  notes,
  tool,
  color,
  fontSize,
  width,
  height,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Stop editing if switching to drawing tools
  useEffect(() => {
    if (tool === 'highlighter' || tool === 'pen' || tool === 'eraser') {
      setEditingId(null);
    }
  }, [tool]);

  if (width <= 0 || height <= 0) return null;

  const isTextTool = tool === 'text';
  const isDrawing = tool === 'highlighter' || tool === 'pen';

  const handleBackgroundClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isTextTool || e.target !== layerRef.current) return;
    const rect = layerRef.current.getBoundingClientRect();
    const x = Math.max(0.01, Math.min(0.88, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.01, Math.min(0.92, (e.clientY - rect.top) / rect.height));

    const newNote: TextNoteAnnotation = {
      id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x,
      y,
      text: '',
      color,
      fontSize,
    };
    onAddNote(newNote);
    setEditingId(newNote.id);
  };

  const handleNoteDragStart = (e: React.PointerEvent, note: TextNoteAnnotation) => {
    if (isDrawing) return;
    if (tool === 'eraser') {
      e.stopPropagation();
      onDeleteNote(note.id);
      return;
    }
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = layerRef.current!.getBoundingClientRect();
    const clickX = (e.clientX - rect.left) / rect.width;
    const clickY = (e.clientY - rect.top) / rect.height;
    setDragging({
      id: note.id,
      offsetX: clickX - note.x,
      offsetY: clickY - note.y,
    });
  };

  const handleNoteDragMove = (e: React.PointerEvent, noteId: string) => {
    if (!dragging || dragging.id !== noteId || !layerRef.current) return;
    const rect = layerRef.current.getBoundingClientRect();
    const nextX = Math.max(0, Math.min(0.94, (e.clientX - rect.left) / rect.width - dragging.offsetX));
    const nextY = Math.max(0, Math.min(0.95, (e.clientY - rect.top) / rect.height - dragging.offsetY));
    onUpdateNote(noteId, { x: nextX, y: nextY });
  };

  const handleNoteDragEnd = (e: React.PointerEvent, noteId: string) => {
    if (!dragging || dragging.id !== noteId) return;
    if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    }
    setDragging(null);
  };

  return (
    <div
      ref={layerRef}
      onClick={handleBackgroundClick}
      style={{ width: `${width}px`, height: `${height}px` }}
      className={`absolute inset-0 z-20 ${
        isTextTool ? 'pointer-events-auto cursor-text' : 'pointer-events-none'
      }`}
    >
      {notes.map((note) => {
        const isEditing = editingId === note.id;
        const computedFontSize = Math.max(10, Math.round(note.fontSize * width));

        return (
          <div
            key={note.id}
            style={{
              left: `${note.x * 100}%`,
              top: `${note.y * 100}%`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (tool === 'eraser') {
                onDeleteNote(note.id);
              }
            }}
            className={`absolute group ${
              isDrawing ? 'pointer-events-none' : 'pointer-events-auto'
            }`}
          >
            {isEditing ? (
              <div className="relative rounded-md bg-white/92 backdrop-blur-xs border border-indigo-500 shadow-lg p-1 min-w-[140px]">
                <textarea
                  autoFocus
                  value={note.text}
                  onChange={(e) => onUpdateNote(note.id, { text: e.target.value })}
                  onBlur={() => {
                    if (!note.text.trim()) {
                      onDeleteNote(note.id);
                    }
                    setEditingId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      if (!note.text.trim()) {
                        onDeleteNote(note.id);
                      }
                      setEditingId(null);
                    }
                  }}
                  placeholder="메모 입력..."
                  rows={Math.max(1, note.text.split('\n').length)}
                  style={{
                    color: note.color,
                    fontSize: `${computedFontSize}px`,
                    lineHeight: 1.35,
                  }}
                  className="bg-transparent focus:outline-none resize min-w-[130px] max-w-[360px] font-medium placeholder-zinc-400 block"
                />
              </div>
            ) : (
              <div
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!isDrawing && tool !== 'eraser') {
                    setEditingId(note.id);
                  }
                }}
                onPointerDown={(e) => handleNoteDragStart(e, note)}
                onPointerMove={(e) => handleNoteDragMove(e, note.id)}
                onPointerUp={(e) => handleNoteDragEnd(e, note.id)}
                className={`relative rounded px-1.5 py-0.5 transition-colors border ${
                  tool === 'eraser'
                    ? 'cursor-cell border-transparent hover:border-rose-500/70 hover:bg-rose-500/15'
                    : 'cursor-move border-transparent hover:border-indigo-400/70 hover:bg-white/75'
                }`}
                title="드래그하여 이동 · 더블클릭하여 수정"
              >
                {/* Hover Controls */}
                {tool !== 'eraser' && (
                  <div
                    className="hidden group-hover:flex items-center gap-0.5 absolute -top-5 left-0 bg-zinc-900/95 border border-zinc-700 rounded px-1 py-0.5 shadow-md"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <GripVertical className="w-2.5 h-2.5 text-zinc-400" />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNote(note.id);
                      }}
                      className="text-zinc-400 hover:text-rose-400 cursor-pointer"
                      title="메모 삭제"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <div
                  style={{
                    color: note.color,
                    fontSize: `${computedFontSize}px`,
                    lineHeight: 1.35,
                  }}
                  className="whitespace-pre-wrap font-medium select-none drop-shadow-[0_0_2px_rgba(255,255,255,0.85)]"
                >
                  {note.text || ' '}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

import React, { useRef, useState } from 'react';
import type { AnnotationPoint, AnnotationStroke } from '../../shared/types';

export type AnnotationTool = 'select' | 'highlighter' | 'pen' | 'text' | 'eraser';

interface AnnotationLayerProps {
  strokes: AnnotationStroke[];
  tool: AnnotationTool;
  color: string;
  size: number;
  width: number;
  height: number;
  onAddStroke: (stroke: AnnotationStroke) => void;
  onEraseStroke: (strokeId: string) => void;
}

function buildSmoothPath(points: AnnotationPoint[], width: number, height: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = points[0].x * width;
    const y = points[0].y * height;
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.1).toFixed(1)} ${(y + 0.1).toFixed(1)}`;
  }

  const pts = points.map((p) => ({ x: p.x * width, y: p.y * height }));
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;

  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}, ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

export const AnnotationLayer: React.FC<AnnotationLayerProps> = ({
  strokes,
  tool,
  color,
  size,
  width,
  height,
  onAddStroke,
  onEraseStroke,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draftStroke, setDraftStroke] = useState<AnnotationStroke | null>(null);
  const isErasingRef = useRef(false);

  if (width <= 0 || height <= 0) return null;

  const isInteractive = tool === 'highlighter' || tool === 'pen' || tool === 'eraser';

  const getNormalizedPoint = (e: React.PointerEvent): AnnotationPoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const hitTestAndErase = (pt: AnnotationPoint) => {
    const px = pt.x * width;
    const py = pt.y * height;

    for (const stroke of strokes) {
      const threshold = Math.max(10, stroke.size * width * 0.75);
      const thresholdSq = threshold * threshold;
      const pts = stroke.points;

      if (pts.length === 1) {
        const dx = px - pts[0].x * width;
        const dy = py - pts[0].y * height;
        if (dx * dx + dy * dy <= thresholdSq) {
          onEraseStroke(stroke.id);
          return;
        }
      } else {
        for (let i = 0; i < pts.length - 1; i++) {
          const dSq = distToSegmentSq(
            px,
            py,
            pts[i].x * width,
            pts[i].y * height,
            pts[i + 1].x * width,
            pts[i + 1].y * height
          );
          if (dSq <= thresholdSq) {
            onEraseStroke(stroke.id);
            return;
          }
        }
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isInteractive || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);

    const pt = getNormalizedPoint(e);
    if (tool === 'eraser') {
      isErasingRef.current = true;
      hitTestAndErase(pt);
      return;
    }

    setDraftStroke({
      id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tool,
      color,
      size,
      opacity: tool === 'highlighter' ? 0.42 : 0.95,
      points: [pt],
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isInteractive) return;
    if (tool === 'eraser') {
      if (!isErasingRef.current) return;
      hitTestAndErase(getNormalizedPoint(e));
      return;
    }

    if (!draftStroke) return;
    const pt = getNormalizedPoint(e);
    setDraftStroke((prev) => {
      if (!prev) return null;
      const last = prev.points[prev.points.length - 1];
      // Skip tiny sub-pixel jitters
      if (Math.hypot((pt.x - last.x) * width, (pt.y - last.y) * height) < 1.5) {
        return prev;
      }
      return { ...prev, points: [...prev.points, pt] };
    });
  };

  const finishPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (svgRef.current?.hasPointerCapture(e.pointerId)) {
      svgRef.current.releasePointerCapture(e.pointerId);
    }
    if (tool === 'eraser') {
      isErasingRef.current = false;
      return;
    }
    if (draftStroke) {
      onAddStroke(draftStroke);
      setDraftStroke(null);
    }
  };

  const allStrokes = draftStroke ? [...strokes, draftStroke] : strokes;
  const highlightStrokes = allStrokes.filter((s) => s.tool === 'highlighter');
  const penStrokes = allStrokes.filter((s) => s.tool === 'pen');

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      style={{ touchAction: isInteractive ? 'none' : 'auto' }}
      className={`absolute inset-0 z-10 ${
        isInteractive ? 'pointer-events-auto' : 'pointer-events-none'
      } ${
        tool === 'eraser'
          ? 'cursor-cell'
          : tool === 'highlighter' || tool === 'pen'
            ? 'cursor-crosshair'
            : ''
      }`}
    >
      {/* Highlighter group with multiply blend so underlying PDF text remains crisp */}
      <g style={{ mixBlendMode: 'multiply' }}>
        {highlightStrokes.map((s) => (
          <path
            key={s.id}
            d={buildSmoothPath(s.points, width, height)}
            fill="none"
            stroke={s.color}
            strokeWidth={Math.max(4, s.size * width)}
            strokeOpacity={s.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>

      {/* Pen strokes */}
      <g>
        {penStrokes.map((s) => (
          <path
            key={s.id}
            d={buildSmoothPath(s.points, width, height)}
            fill="none"
            stroke={s.color}
            strokeWidth={Math.max(1.5, s.size * width)}
            strokeOpacity={s.opacity}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
    </svg>
  );
};

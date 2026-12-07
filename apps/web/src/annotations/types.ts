import type { AgentAnnotationPayload } from '@open-design/contracts';

export type AnnotationCaptureMode = 'element' | 'area' | 'text';

export type AnnotationStatus = 'open' | 'in_progress' | 'resolved';

export interface AnnotationComputedStyles {
  fontSize: string;
  color: string;
  backgroundColor: string;
  padding: string;
  margin: string;
  display: string;
}

export interface AnnotationBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AnnotationViewport {
  width: number;
  height: number;
  route: string;
}

export interface UIAnnotationTarget {
  /** Source-mapped JSX OID (`filePath:start:end`) when available. */
  oid?: string;
  filePath: string;
  lineRange?: [number, number];
  componentName?: string;
  cssSelector: string;
  tailwindClasses: string[];
  selectedText?: string;
  computedStyles: AnnotationComputedStyles;
  boundingBox: AnnotationBoundingBox;
  viewport: AnnotationViewport;
}

export interface UIAnnotation {
  id: string;
  status: AnnotationStatus;
  mode: AnnotationCaptureMode;
  note: string;
  target: UIAnnotationTarget;
  /** Optional screen key for multi-screen workbenches. */
  screen?: string;
  /** Optional revision id for revision-scoped workbenches. */
  revision?: number;
  /** Normalized pin coordinate [0..1] relative to viewport/document for resilient re-anchoring. */
  pin: { x: number; y: number };
  /** Optional normalized area box [0..1] for `area` capture mode. */
  areaRect?: { x: number; y: number; width: number; height: number };
  createdAt: number;
}

export function toAgentAnnotationPayload(annotation: UIAnnotation): AgentAnnotationPayload {
  return {
    id: annotation.id,
    status: annotation.status,
    mode: annotation.mode,
    note: annotation.note,
    target: {
      ...(annotation.target.oid ? { oid: annotation.target.oid } : {}),
      filePath: annotation.target.filePath,
      ...(annotation.target.lineRange ? { lineRange: annotation.target.lineRange } : {}),
      tagName: annotation.target.cssSelector.split(/[.#\s>]/).filter(Boolean).at(-1) || 'div',
      ...(annotation.target.componentName ? { componentName: annotation.target.componentName } : {}),
      cssSelector: annotation.target.cssSelector,
      tailwindClasses: [...annotation.target.tailwindClasses],
      ...(annotation.target.selectedText ? { selectedText: annotation.target.selectedText } : {}),
      computedStyles: { ...annotation.target.computedStyles },
      boundingBox: { ...annotation.target.boundingBox },
      viewport: { ...annotation.target.viewport },
    },
    createdAt: annotation.createdAt,
  };
}

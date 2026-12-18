/**
 * Typed postMessage contract between the Thin Iframe Sensor and the Host Selection Overlay.
 * Adapted in part from Onlook (Apache-2.0) canvas interaction architecture.
 */

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HitStackItem {
  oid: string;
  tagName: string;
  dynamicFlags: string[];
  rect: RectBox;
  isTextLeaf: boolean;
  /** Live rendered text of the element (trimmed, capped) for text-edit detection. */
  text?: string;
}

export interface SiblingRectInfo {
  oid: string;
  rect: RectBox;
}

export interface ParentLayoutInfo {
  oid: string;
  display: string;
  flexDirection: string;
  rect: RectBox;
  siblings: SiblingRectInfo[];
}

export interface ClickModifiers {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Element snapshot reported by the in-frame sensor for host annotation hit-tests. */
export interface AnnotationHitItem {
  oid?: string;
  tagName: string;
  className: string;
  label: string;
  cssSelector: string;
  componentName?: string;
  rect: RectBox;
  computedStyles: {
    fontSize: string;
    color: string;
    backgroundColor: string;
    padding: string;
    margin: string;
    display: string;
  };
}

export type SensorToHostMessage =
  | {
      type: 'proto-canvas-v2:ready';
      frameId: string;
      viewport: { width: number; height: number };
    }
  | {
      type: 'proto-canvas-v2:hover';
      frameId: string;
      stack: HitStackItem[];
      altKey: boolean;
    }
  | {
      type: 'proto-canvas-v2:select';
      frameId: string;
      stack: HitStackItem[];
      modifiers: ClickModifiers;
      detail: number;
    }
  | {
      type: 'proto-canvas-v2:rects';
      frameId: string;
      selectedRect: RectBox | null;
      hoverRect: RectBox | null;
      parentInfo: ParentLayoutInfo | null;
      computedSummary: Record<string, string> | null;
    }
  | {
      type: 'proto-canvas-v2:inline-text-commit';
      frameId: string;
      oid: string;
      value: string;
    }
  | {
      type: 'proto-canvas-v2:inline-text-cancel';
      frameId: string;
      oid: string;
    }
  | {
      type: 'proto-canvas-v2:hit-test-result';
      frameId: string;
      requestId: string;
      stack: AnnotationHitItem[];
      containedElements: string[];
    };

export type HostToSensorMessage =
  | { type: 'proto-canvas-v2:set-mode'; frameId: string; enabled: boolean }
  | {
      type: 'proto-canvas-v2:measure';
      frameId: string;
      selectedOid: string | null;
      hoverOid: string | null;
    }
  | { type: 'proto-canvas-v2:start-inline-text'; frameId: string; oid: string }
  | {
      type: 'proto-canvas-v2:optimistic';
      frameId: string;
      oid: string;
      patch: {
        styles?: Record<string, string | null>;
        classes?: string[];
        text?: string;
        attrs?: Record<string, string | null>;
      };
    }
  | { type: 'proto-canvas-v2:clear-optimistic'; frameId: string; oid?: string }
  | { type: 'proto-canvas-v2:set-freeze'; frameId: string; frozen: boolean }
  | {
      type: 'proto-canvas-v2:hit-test';
      frameId: string;
      requestId: string;
      x: number;
      y: number;
      area?: { left: number; top: number; width: number; height: number };
    };

export function isSensorToHostMessage(data: unknown): data is SensorToHostMessage {
  return (
    typeof data === 'object' &&
    data !== null &&
    'type' in data &&
    typeof (data as { type: unknown }).type === 'string' &&
    (data as { type: string }).type.startsWith('proto-canvas-v2:')
  );
}

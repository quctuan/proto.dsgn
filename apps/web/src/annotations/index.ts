export { AnnotationCanvasOverlay, type AnnotationCanvasOverlayProps } from './AnnotationCanvasOverlay';
export { AnnotationsPanel, type AnnotationsPanelProps } from './AnnotationsPanel';
export {
  formatAnnotationBatchMarkdown,
  formatAnnotationMarkdown,
} from './format-handoff';
export {
  ANNOTATION_FREEZE_CSS,
  ANNOTATION_FREEZE_STYLE_ID,
  buildCssSelector,
  describeElementSmart,
  extractElementAnnotationTarget,
  extractElementsInArea,
  extractTextAnnotationTarget,
  lineRangeFromOid,
  readComputedSummary,
  setDocumentAnimationFreeze,
  type AnnotationHitSnapshot,
} from './freeze';
export {
  toAgentAnnotationPayload,
  type AnnotationBoundingBox,
  type AnnotationCaptureMode,
  type AnnotationComputedStyles,
  type AnnotationOutputDetail,
  type AnnotationStatus,
  type AnnotationViewport,
  type UIAnnotation,
  type UIAnnotationTarget,
} from './types';

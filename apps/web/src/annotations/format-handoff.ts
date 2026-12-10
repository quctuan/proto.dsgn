import type { AnnotationOutputDetail, UIAnnotation } from './types';

function formatSourceLocation(annotation: UIAnnotation): string {
  const { filePath, lineRange, componentName } = annotation.target;
  const parts: string[] = [];
  if (lineRange) {
    parts.push(lineRange[0] === lineRange[1] ? `line ${lineRange[0]}` : `lines ${lineRange[0]}–${lineRange[1]}`);
  }
  if (componentName) {
    parts.push(`<${componentName}>`);
  }
  return parts.length > 0 ? `\`${filePath}\` (${parts.join(', ')})` : `\`${filePath}\``;
}

function formatComputedSummary(annotation: UIAnnotation): string {
  const { computedStyles, boundingBox } = annotation.target;
  const entries: string[] = [];
  if (computedStyles.display) entries.push(`display: ${computedStyles.display}`);
  if (computedStyles.fontSize) entries.push(`font-size: ${computedStyles.fontSize}`);
  if (computedStyles.padding && computedStyles.padding !== '0px') entries.push(`padding: ${computedStyles.padding}`);
  if (computedStyles.margin && computedStyles.margin !== '0px') entries.push(`margin: ${computedStyles.margin}`);
  if (computedStyles.color) entries.push(`color: ${computedStyles.color}`);
  if (
    computedStyles.backgroundColor &&
    computedStyles.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
    computedStyles.backgroundColor !== 'transparent'
  ) {
    entries.push(`background: ${computedStyles.backgroundColor}`);
  }
  entries.push(`size: ${Math.round(boundingBox.width)}×${Math.round(boundingBox.height)}px`);
  return entries.join('; ');
}

/**
 * Formats a single UIAnnotation into the deterministic Agentation Markdown block
 * supporting Compact / Standard / Detailed / Forensic output levels (agentation.com/output).
 */
export function formatAnnotationMarkdown(
  annotation: UIAnnotation,
  index = 1,
  detail: AnnotationOutputDetail = 'standard',
): string {
  const lines: string[] = [];
  lines.push(`### UI Annotation #${index} [${annotation.status}] (${annotation.mode})`);
  lines.push(`- **Note:** ${annotation.note.trim()}`);
  if (annotation.pageId) lines.push(`- **Page ID:** \`${annotation.pageId}\``);
  if (annotation.sourceView) lines.push(`- **View:** ${annotation.sourceView === 'screens' ? 'Screens' : 'Preview'}`);
  if (annotation.frameId) lines.push(`- **Frame ID:** \`${annotation.frameId}\``);

  if (detail === 'compact') {
    const label = annotation.target.elementLabel || annotation.target.cssSelector;
    lines.push(`- **Element:** \`${label}\` in \`${annotation.target.filePath}\``);
    if (annotation.target.selectedText) {
      lines.push(`- **Selected Text:** "${annotation.target.selectedText.trim()}"`);
    }
    return lines.join('\n');
  }

  if (annotation.target.elementLabel) {
    lines.push(`- **Element:** ${annotation.target.elementLabel}`);
  }
  lines.push(`- **Source:** ${formatSourceLocation(annotation)}`);
  if (annotation.target.oid) {
    lines.push(`- **OID:** \`${annotation.target.oid}\``);
  }
  if (annotation.target.cssSelector) {
    lines.push(`- **Selector:** \`${annotation.target.cssSelector}\``);
  }
  if (annotation.target.tailwindClasses.length > 0) {
    lines.push(`- **Classes:** \`${annotation.target.tailwindClasses.join(' ')}\``);
  }
  if (annotation.target.containedElements && annotation.target.containedElements.length > 0) {
    lines.push(`- **Elements in area:** ${annotation.target.containedElements.map((item) => `\`${item}\``).join(', ')}`);
  }
  if (annotation.target.selectedText) {
    lines.push(`- **Selected Text:** "${annotation.target.selectedText.trim()}"`);
  }
  if (detail === 'detailed' || detail === 'forensic') {
    const { x, y, width, height } = annotation.target.boundingBox;
    lines.push(`- **Bounding Box:** \`x:${Math.round(x)}, y:${Math.round(y)}, ${Math.round(width)}×${Math.round(height)}px\``);
  }
  lines.push(`- **Computed:** \`${formatComputedSummary(annotation)}\``);
  lines.push(
    `- **Viewport:** \`${Math.round(annotation.target.viewport.width)}×${Math.round(annotation.target.viewport.height)}\` (\`${annotation.target.viewport.route}\`)`,
  );
  return lines.join('\n');
}

/**
 * Formats a batch of UI Annotations into an agent-ready Markdown prompt for
 * "Send batch to AI Chat" and "Copy for Agent".
 */
export function formatAnnotationBatchMarkdown(
  annotations: readonly UIAnnotation[],
  options?: { onlyOpen?: boolean; detail?: AnnotationOutputDetail },
): string {
  const list = options?.onlyOpen
    ? annotations.filter((item) => item.status === 'open')
    : [...annotations];

  if (list.length === 0) return '';

  const detail = options?.detail ?? 'standard';
  const header = [
    `## UI Annotation Batch (${list.length} ${list.length === 1 ? 'item' : 'items'})`,
    'Apply each annotation accurately in the referenced source file. Prefer clean Tailwind utility classes over inline styles, and preserve unrelated elements and interactions.',
    '',
  ].join('\n');

  const body = list.map((item, idx) => formatAnnotationMarkdown(item, idx + 1, detail)).join('\n\n');
  return `${header}\n${body}`;
}

import { getShadcnVirtualFiles } from '@open-design/tailwind-ast-engine';

export type ExportFiles = Record<string, string>;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function normalizeZipPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .join('/');
}

/**
 * Pure TypeScript ZIP builder (STORE method, UTF-8 flag 0x0800, standard CRC-32).
 * Produces a valid .zip binary archive in the browser with zero external dependencies.
 */
export function buildZipArchive(files: ExportFiles, now = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = dosDateTime(now);

  interface Entry {
    nameBytes: Uint8Array;
    dataBytes: Uint8Array;
    crc: number;
    offset: number;
  }

  const entries: Entry[] = [];
  const localParts: Uint8Array[] = [];
  let offset = 0;

  for (const [rawName, content] of Object.entries(files)) {
    const cleanName = normalizeZipPath(rawName);
    if (!cleanName) continue;
    const nameBytes = encoder.encode(cleanName);
    const dataBytes = encoder.encode(content);
    const crc = crc32(dataBytes);

    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); // Local file header signature
    view.setUint16(4, 20, true); // Version needed to extract (2.0)
    view.setUint16(6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(8, 0, true); // Compression method: 0 (store)
    view.setUint16(10, dosTime, true);
    view.setUint16(12, dosDate, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, dataBytes.length, true); // Compressed size
    view.setUint32(22, dataBytes.length, true); // Uncompressed size
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true); // Extra field length
    header.set(nameBytes, 30);

    entries.push({ nameBytes, dataBytes, crc, offset });
    localParts.push(header, dataBytes);
    offset += header.length + dataBytes.length;
  }

  const centralParts: Uint8Array[] = [];
  let centralSize = 0;

  for (const entry of entries) {
    const header = new Uint8Array(46 + entry.nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x02014b50, true); // Central directory file header signature
    view.setUint16(4, 20, true); // Version made by
    view.setUint16(6, 20, true); // Version needed to extract
    view.setUint16(8, 0x0800, true); // UTF-8 flag
    view.setUint16(10, 0, true); // Method: store
    view.setUint16(12, dosTime, true);
    view.setUint16(14, dosDate, true);
    view.setUint32(16, entry.crc, true);
    view.setUint32(20, entry.dataBytes.length, true);
    view.setUint32(24, entry.dataBytes.length, true);
    view.setUint16(28, entry.nameBytes.length, true);
    view.setUint16(30, 0, true); // Extra field length
    view.setUint16(32, 0, true); // File comment length
    view.setUint16(34, 0, true); // Disk number start
    view.setUint16(36, 0, true); // Internal file attributes
    view.setUint32(38, 0, true); // External file attributes
    view.setUint32(42, entry.offset, true); // Relative offset of local header
    header.set(entry.nameBytes, 46);

    centralParts.push(header);
    centralSize += header.length;
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true); // End of central directory signature
  eocdView.setUint16(4, 0, true); // Disk number
  eocdView.setUint16(6, 0, true); // Disk with central directory
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true); // Offset of central directory
  eocdView.setUint16(20, 0, true); // Comment length

  const totalLength = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, cursor);
    cursor += part.length;
  }
  archive.set(eocd, cursor);
  return archive;
}

export function slugifyFileName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'proto-dsgn-project';
}

export function includePreviewUiFiles(files: ExportFiles): ExportFiles {
  const referencesKit = Object.entries(files).some(([name, content]) =>
    /\.[cm]?[jt]sx?$/.test(name) && /['"]@\/(?:components\/ui(?:\/|['"])|lib\/utils['"])/.test(content)
  );
  return referencesKit ? { ...getShadcnVirtualFiles(), ...files } : files;
}

export function downloadCodeZip(files: ExportFiles, zipName: string): number {
  const entries = Object.keys(files);
  const archive = buildZipArchive(files);
  const copy = new Uint8Array(archive.byteLength);
  copy.set(archive);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipName.endsWith('.zip') ? zipName : `${zipName}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return entries.length;
}

function languageForFile(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'tsx':
      return 'tsx';
    case 'ts':
      return 'ts';
    case 'jsx':
      return 'jsx';
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'js';
    case 'css':
      return 'css';
    case 'html':
    case 'htm':
      return 'html';
    case 'json':
      return 'json';
    case 'md':
      return 'markdown';
    case 'svg':
      return 'svg';
    default:
      return '';
  }
}

export function formatCodeAsPrompt(input: {
  projectTitle: string;
  revisionId: number;
  revisionLabel: string;
  activeFile?: string;
  files: ExportFiles;
}): string {
  const keys = Object.keys(input.files).sort((a, b) => {
    if (a === input.activeFile) return -1;
    if (b === input.activeFile) return 1;
    return a.localeCompare(b);
  });

  const sections: string[] = [
    `# Project: ${input.projectTitle}`,
    `Version: v${input.revisionId} (${input.revisionLabel})`,
    ...(input.activeFile ? [`Active file: \`${input.activeFile}\``] : []),
    `Files included: ${keys.length}`,
    '',
    'Recreate or continue building this UI design faithfully, preserving its layout, typography, spacing, tokens, and Phosphor Icons.',
    '',
  ];

  for (const filePath of keys) {
    const content = input.files[filePath] ?? '';
    const lang = languageForFile(filePath);
    sections.push(`## \`${filePath}\``);
    sections.push(`\`\`\`${lang}`);
    sections.push(content.replace(/\s+$/, ''));
    sections.push('```');
    sections.push('');
  }

  return sections.join('\n').trimEnd() + '\n';
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}

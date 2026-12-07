import { BookOpenIcon } from '@phosphor-icons/react/dist/ssr/BookOpen';
import { CubeIcon } from '@phosphor-icons/react/dist/ssr/Cube';
import { FigmaLogoIcon } from '@phosphor-icons/react/dist/ssr/FigmaLogo';
import { FileIcon } from '@phosphor-icons/react/dist/ssr/File';
import { FileAudioIcon } from '@phosphor-icons/react/dist/ssr/FileAudio';
import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { FileDocIcon } from '@phosphor-icons/react/dist/ssr/FileDoc';
import { FilePdfIcon } from '@phosphor-icons/react/dist/ssr/FilePdf';
import { FilePptIcon } from '@phosphor-icons/react/dist/ssr/FilePpt';
import { FileXlsIcon } from '@phosphor-icons/react/dist/ssr/FileXls';
import { FileZipIcon } from '@phosphor-icons/react/dist/ssr/FileZip';
import { GifIcon } from '@phosphor-icons/react/dist/ssr/Gif';
import { MarkdownLogoIcon } from '@phosphor-icons/react/dist/ssr/MarkdownLogo';
import { TextTIcon } from '@phosphor-icons/react/dist/ssr/TextT';

export type FileTypeIconName =
  | 'audio'
  | 'code'
  | 'ebook'
  | 'excel'
  | 'figma'
  | 'font'
  | 'gif'
  | 'markdown'
  | 'model3d'
  | 'pdf'
  | 'ppt'
  | 'unknown'
  | 'word'
  | 'zip';

/** The families that show a thumbnail instead of a glyph. */
export type FilePreviewKind = 'image' | 'vector' | 'video';

function extensionOf(name: string): string {
  return /\.([a-z0-9_]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
}

const VIDEO_EXTENSIONS = new Set([
  '3gp', 'avi', 'flv', 'm4v', 'mkv', 'mov', 'mp4', 'mpeg', 'mpg', 'ogv', 'webm', 'wmv',
]);

/** Raster only — `svg` is a vector and answers `'vector'` below. */
const IMAGE_EXTENSIONS = new Set([
  'avif', 'bmp', 'gif', 'heic', 'heif', 'ico', 'jpeg', 'jpg', 'png', 'tif', 'tiff', 'webp',
]);

/** Browser-renderable vectors. `.ai` / `.eps` are vectors too, but nothing can
 *  draw them here, so they take a glyph like any other opaque document. */
const VECTOR_EXTENSIONS = new Set(['svg']);

const ICON_BY_EXTENSION = new Map<string, FileTypeIconName>([
  // Figma (per product: Figma 使用 figma 的 icon)
  ...(['fig', 'figma', 'jam'] as const).map((ext) => [ext, 'figma'] as const),
  // 3D / CAD / 工程 (per product: 使用 3d 的 icon)
  ...([
    '3dm', '3ds', '3mf', 'blend', 'catpart', 'dae', 'dwg', 'dxf', 'fbx', 'glb', 'gltf',
    'iam', 'iges', 'igs', 'ipt', 'obj', 'ply', 'prt', 'skp', 'sldasm', 'sldprt', 'step',
    'stl', 'stp', 'usd', 'usda', 'usdc', 'usdz', 'x_t',
  ] as const).map((ext) => [ext, 'model3d'] as const),
  ...(['csv', 'numbers', 'tsv', 'xls', 'xlsm', 'xlsx'] as const)
    .map((ext) => [ext, 'excel'] as const),
  ...(['doc', 'docx', 'odt', 'pages', 'rtf'] as const).map((ext) => [ext, 'word'] as const),
  ...(['key', 'odp', 'ppt', 'pptx'] as const).map((ext) => [ext, 'ppt'] as const),
  ...(['pdf'] as const).map((ext) => [ext, 'pdf'] as const),
  ...(['markdown', 'md', 'mdx'] as const).map((ext) => [ext, 'markdown'] as const),
  ...([
    'astro', 'bash', 'c', 'cc', 'cjs', 'cpp', 'cs', 'css', 'dart', 'fish', 'go', 'gradle',
    'h', 'hpp', 'htm', 'html', 'ini', 'ipynb', 'java', 'js', 'json', 'json5', 'jsx', 'kt',
    'kts', 'less', 'lua', 'mjs', 'php', 'pl', 'ps1', 'py', 'r', 'rb', 'rs', 'sass', 'scala',
    'scss', 'sh', 'sql', 'svelte', 'swift', 'toml', 'ts', 'tsx', 'vue', 'xml', 'yaml', 'yml',
    'zsh',
  ] as const).map((ext) => [ext, 'code'] as const),
  ...(['7z', 'bz2', 'gz', 'rar', 'tar', 'tgz', 'xz', 'zip', 'zst'] as const)
    .map((ext) => [ext, 'zip'] as const),
  ...([
    'aac', 'aif', 'aiff', 'flac', 'm4a', 'mid', 'midi', 'mp3', 'oga', 'ogg', 'opus', 'wav',
    'wma',
  ] as const).map((ext) => [ext, 'audio'] as const),
  ...(['eot', 'otf', 'ttc', 'ttf', 'woff', 'woff2'] as const)
    .map((ext) => [ext, 'font'] as const),
  ...(['azw', 'azw3', 'djvu', 'epub', 'fb2', 'mobi'] as const)
    .map((ext) => [ext, 'ebook'] as const),
  ...(['gif'] as const).map((ext) => [ext, 'gif'] as const),
]);

/**
 * Which of the three thumbnail families this file belongs to, or `null` when it
 * is a document that leads with a glyph.
 *
 * The name decides it; the MIME type is only consulted when there is no usable
 * extension (a pasted screenshot, a drag from an app that names its payload
 * `image`), because a browser's guess at a type is far less reliable than the
 * name the user is looking at.
 */
export function fileTypePreviewKind(name: string, mime?: string): FilePreviewKind | null {
  const ext = extensionOf(name);
  if (ext) {
    if (VECTOR_EXTENSIONS.has(ext)) return 'vector';
    if (IMAGE_EXTENSIONS.has(ext)) return 'image';
    if (VIDEO_EXTENSIONS.has(ext)) return 'video';
    // A known document extension is the answer even if the MIME disagrees.
    if (ICON_BY_EXTENSION.has(ext)) return null;
  }
  const type = (mime ?? '').toLowerCase();
  if (type === 'image/svg+xml') return 'vector';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  return null;
}

/** The glyph a chip leads with when it is NOT showing a thumbnail. */
export function resolveFileTypeIcon(name: string, mime?: string): FileTypeIconName {
  const ext = extensionOf(name);
  const byExtension = ext ? ICON_BY_EXTENSION.get(ext) : undefined;
  if (byExtension) return byExtension;

  const type = (mime ?? '').toLowerCase();
  if (type.startsWith('audio/')) return 'audio';
  if (type === 'application/pdf') return 'pdf';
  if (type === 'text/markdown') return 'markdown';
  if (type.startsWith('font/')) return 'font';
  if (type === 'application/zip' || type === 'application/x-tar' || type === 'application/gzip') {
    return 'zip';
  }
  if (type === 'application/json' || type === 'application/xml' || type.startsWith('text/x-')) {
    return 'code';
  }
  return 'unknown';
}

/**
 * The glyph a thumbnail family falls back to when its thumbnail cannot be
 * produced — a GIF whose object URL failed, a video the browser won't decode.
 * Raster and vector have no artwork of their own in the supplied set (they are
 * never meant to be seen as a glyph), so they take the neutral one.
 */
export function previewFallbackIcon(kind: FilePreviewKind, name: string): FileTypeIconName {
  if (kind === 'image' && extensionOf(name) === 'gif') return 'gif';
  return 'unknown';
}

interface Props {
  name: FileTypeIconName;
  /** Rendered edge length in px. */
  size?: number;
}

const glyphs = {
  figma: FigmaLogoIcon,
  model3d: CubeIcon,
  excel: FileXlsIcon,
  word: FileDocIcon,
  ppt: FilePptIcon,
  pdf: FilePdfIcon,
  markdown: MarkdownLogoIcon,
  code: FileCodeIcon,
  zip: FileZipIcon,
  gif: GifIcon,
  audio: FileAudioIcon,
  ebook: BookOpenIcon,
  font: TextTIcon,
  unknown: FileIcon,
};

export function FileTypeIcon({ name, size = 16 }: Props) {
  const Glyph = glyphs[name];
  return <Glyph size={size} aria-hidden focusable="false" />;
}

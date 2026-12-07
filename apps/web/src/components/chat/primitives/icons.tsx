import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { ArrowUpIcon } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { EyeIcon } from '@phosphor-icons/react/dist/ssr/Eye';
import { FileIcon } from '@phosphor-icons/react/dist/ssr/File';
import { FilePlusIcon } from '@phosphor-icons/react/dist/ssr/FilePlus';
import { ImageIcon as ImageGlyph } from '@phosphor-icons/react/dist/ssr/Image';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { MusicNoteIcon } from '@phosphor-icons/react/dist/ssr/MusicNote';
import { PaletteIcon as PaletteGlyph } from '@phosphor-icons/react/dist/ssr/Palette';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { TerminalIcon } from '@phosphor-icons/react/dist/ssr/Terminal';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { WrenchIcon } from '@phosphor-icons/react/dist/ssr/Wrench';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import type { ReactElement } from 'react';
import type { ToolKind } from '../../../runtime/chat/tool-kind';

export const ReadIcon = (): ReactElement => <EyeIcon aria-hidden />;
export const WriteIcon = (): ReactElement => <PencilSimpleIcon aria-hidden />;
export const CreateIcon = (): ReactElement => <FilePlusIcon weight="fill" aria-hidden />;
export const DeleteIcon = (): ReactElement => <TrashIcon aria-hidden />;
export const SearchIcon = (): ReactElement => <MagnifyingGlassIcon aria-hidden />;
export const ExecIcon = (): ReactElement => <TerminalIcon aria-hidden />;
export const ImageIcon = (): ReactElement => <ImageGlyph aria-hidden />;
export const AudioIcon = (): ReactElement => <MusicNoteIcon aria-hidden />;
export const VideoIcon = (): ReactElement => <VideoCameraIcon aria-hidden />;
export const ToolFallbackIcon = (): ReactElement => <WrenchIcon aria-hidden />;
export const ChevronIcon = (): ReactElement => <CaretDownIcon aria-hidden />;
export const FailIcon = (): ReactElement => <WarningCircleIcon weight="fill" aria-hidden />;
export const RetryIcon = (): ReactElement => <ArrowClockwiseIcon weight="bold" aria-hidden />;
export const PaletteIcon = (): ReactElement => <PaletteGlyph aria-hidden />;

type ChatButtonIconProps = { size?: number; className?: string };

export const ChatSendArrowIcon = ({ size = 16, className }: ChatButtonIconProps = {}): ReactElement => (
  <ArrowUpIcon size={size} className={className} weight="bold" aria-hidden />
);
export const ChatPlusIcon = ({ size = 16, className }: ChatButtonIconProps = {}): ReactElement => (
  <PlusIcon size={size} className={className} aria-hidden />
);
export const ComposerPaletteIcon = ({ size = 16, className }: ChatButtonIconProps = {}): ReactElement => (
  <PaletteGlyph size={size} className={className} aria-hidden />
);
export const QueueTrashIcon = ({ size = 13, className }: ChatButtonIconProps = {}): ReactElement => (
  <TrashIcon size={size} className={className} aria-hidden />
);
export const ChatFileIcon = ({ size = 15, className }: ChatButtonIconProps = {}): ReactElement => (
  <FileIcon size={size} className={className} aria-hidden />
);
export const ChatCloseIcon = ({ size = 10, className }: ChatButtonIconProps = {}): ReactElement => (
  <XIcon size={size} className={className} aria-hidden />
);
export const ChatPlayIcon = ({ size = 12, className }: ChatButtonIconProps = {}): ReactElement => (
  <PlayIcon size={size} className={className} weight="fill" aria-hidden />
);

export const TICK_IMAGE_VAR = 'var(--chat-tick-img)';

export function toolIcon(kind: ToolKind): ReactElement {
  switch (kind) {
    case 'read': return <ReadIcon />;
    case 'write': return <CreateIcon />;
    case 'edit': return <WriteIcon />;
    case 'delete': return <DeleteIcon />;
    case 'search': return <SearchIcon />;
    case 'exec': return <ExecIcon />;
    case 'image': return <ImageGlyph />;
    default: return <ToolFallbackIcon />;
  }
}

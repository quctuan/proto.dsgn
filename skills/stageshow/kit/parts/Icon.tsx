import type { CSSProperties } from 'react'
import './Icon.css'
import { CpuIcon, ContactlessPaymentIcon, ArchiveIcon as Archive, ArrowRightIcon as ArrowRight, ArrowUpRightIcon as ArrowUpRight, BellIcon as Bell, CalendarIcon as Calendar, CheckIcon as Check, CaretDownIcon as ChevronDown, CaretRightIcon as ChevronRight, ClockIcon as Clock, CreditCardIcon as CreditCard, DotsThreeIcon as Ellipsis, FileIcon as File, GlobeIcon as Globe, DotsSixVerticalIcon as GripVertical, HeartIcon as Heart, HouseIcon as House, LockIcon as Lock, EnvelopeSimpleIcon as Mail, PauseIcon as Pause, PlayIcon as Play, PlusIcon as Plus, ScanSmileyIcon as ScanFace, MagnifyingGlassIcon as Search, PaperPlaneTiltIcon as Send, GearIcon as Settings, StarIcon as Star, TrashIcon as Trash2, UserIcon as User, WifiHighIcon as Wifi, XIcon as X, LightningIcon as Zap } from '@phosphor-icons/react'

const glyphs = {
  check: Check, plus: Plus, close: X, 'chevron-right': ChevronRight, 'chevron-down': ChevronDown, search: Search, globe: Globe,
  external: ArrowUpRight, clock: Clock, archive: Archive, trash: Trash2, more: Ellipsis, arrow: ArrowRight, file: File, user: User,
  bell: Bell, card: CreditCard, bolt: Zap, lock: Lock, play: Play, pause: Pause, faceid: ScanFace, wifi: Wifi, heart: Heart,
  star: Star, calendar: Calendar, mail: Mail, send: Send, home: House, gear: Settings, grip: GripVertical,
  chip: CpuIcon, contactless: ContactlessPaymentIcon,
} as const
export type IconName = keyof typeof glyphs

export function Icon({ name, size = 16, stroke = 1.5, filled, className, style }: { name: IconName; size?: number; stroke?: number; filled?: boolean; className?: string; style?: CSSProperties }) {
  const Glyph = glyphs[name]
  const weight = filled ? 'fill' : stroke < 1.4 ? 'light' : stroke >= 2.1 ? 'bold' : 'regular'
  return <Glyph size={size} weight={weight} className={`ss-icon${className ? ` ${className}` : ''}`} style={style} aria-hidden />
}

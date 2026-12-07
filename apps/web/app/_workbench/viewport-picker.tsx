'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CaretDownIcon as ChevronDown } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { MonitorIcon as Monitor } from '@phosphor-icons/react/dist/ssr/Monitor';
import { DeviceMobileIcon as Smartphone } from '@phosphor-icons/react/dist/ssr/DeviceMobile';
import { DeviceTabletIcon as Tablet } from '@phosphor-icons/react/dist/ssr/DeviceTablet';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './arc/button';
import { SharedLayoutBg } from './shared-layout-bg';
import styles from './screens-board.module.css';

// Keep the original order for board layouts saved with numeric preset indexes.
const legacyViewports = [
  { id: 'responsive', label: 'Responsive', w: 900, h: 600, icon: Monitor },
  { id: 'tablet', label: 'Tablet', w: 768, h: 1024, icon: Tablet },
  { id: 'ipad-13', label: 'iPad 13″', w: 1024, h: 1366, icon: Tablet },
  { id: 'ipad-11', label: 'iPad 11″', w: 834, h: 1210, icon: Tablet },
  { id: 'mobile', label: 'Mobile', w: 375, h: 667, icon: Smartphone },
  { id: 'iphone-16', label: 'iPhone 16', w: 393, h: 852, icon: Smartphone },
  { id: 'iphone-17', label: 'iPhone 17 / 17 Pro', w: 402, h: 874, icon: Smartphone },
  { id: 'android-compact', label: 'Android Compact', w: 412, h: 917, icon: Smartphone },
] as const;

const desktopViewport = { id: 'desktop', label: 'Desktop', w: 1440, h: 900, icon: Monitor } as const;
const viewportOptions = [legacyViewports[0], desktopViewport, ...legacyViewports.slice(1)];
type ViewportPreset = (typeof viewportOptions)[number];
export type ViewportId = ViewportPreset['id'];

export function viewportPreset(id?: ViewportId | number): ViewportPreset {
  const preset = typeof id === 'number' ? legacyViewports[id] : viewportOptions.find((item) => item.id === id);
  return preset ?? legacyViewports[0];
}

export function ViewportPicker({ current, label, placement, onChange }: {
  current: ViewportPreset;
  label: string;
  placement: 'above' | 'below';
  onChange: (viewport: ViewportId) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const optionsId = useId();

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const dismissOnFrameFocus = () => {
      if (document.activeElement instanceof HTMLIFrameElement) setOpen(false);
    };
    document.addEventListener('pointerdown', dismissOutside);
    window.addEventListener('blur', dismissOnFrameFocus);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      window.removeEventListener('blur', dismissOnFrameFocus);
    };
  }, [open]);

  function closeAndFocusTrigger() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div
      ref={root}
      className={styles.viewportPicker}
      data-placement={placement}
      onBlur={(event) => {
        // Pointer activation can blur the trigger without focusing the option.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closeAndFocusTrigger();
      }}
    >
      <Button
        ref={trigger}
        type="button"
        variant="ghost"
        size="sm"
        className={styles.deviceButton}
        aria-label={label}
        aria-description={current.label}
        title={current.label}
        aria-expanded={open}
        aria-controls={open ? optionsId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <current.icon size={16} aria-hidden="true" />
        <span className={styles.deviceLabel}>{current.label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </Button>
      {open && (
        <SharedLayoutBg id={optionsId} className={styles.deviceMenu} label={`${label} options`}>
          {viewportOptions.map((preset) => {
            const selected = preset.id === current.id;
            return (
              <button key={preset.id} type="button" aria-pressed={selected} onClick={() => {
                if (!selected) onChange(preset.id);
                closeAndFocusTrigger();
              }}>
                <preset.icon size={16} aria-hidden="true" />
                <span>{preset.label}</span>
                <small>{preset.id !== 'responsive' && `${preset.w} × ${preset.h}`}</small>
                <span className={styles.check}>{selected && <Check size={15} aria-hidden="true" />}</span>
              </button>
            );
          })}
        </SharedLayoutBg>
      )}
    </div>
  );
}

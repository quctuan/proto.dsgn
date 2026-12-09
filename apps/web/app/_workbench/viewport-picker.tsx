'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CaretDownIcon as ChevronDown } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { MonitorIcon as Monitor } from '@phosphor-icons/react/dist/ssr/Monitor';
import { DeviceMobileIcon as Smartphone } from '@phosphor-icons/react/dist/ssr/DeviceMobile';
import { DeviceTabletIcon as Tablet } from '@phosphor-icons/react/dist/ssr/DeviceTablet';
import { useEffect, useState } from 'react';
import { Button } from './arc/button';
import { DropdownContent, DropdownMenu, menuStyles } from './proto-menu';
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
  useEffect(() => {
    if (!open) return;
    const dismissOnFrameFocus = () => {
      if (document.activeElement instanceof HTMLIFrameElement) setOpen(false);
    };
    window.addEventListener('blur', dismissOnFrameFocus);
    return () => window.removeEventListener('blur', dismissOnFrameFocus);
  }, [open]);

  return (
    <div className={styles.viewportPicker} data-placement={placement}>
      <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenu.Trigger asChild>
          <Button type="button" variant="ghost" size="sm" className={styles.deviceButton}
            aria-label={label} aria-description={current.label} title={current.label}>
            <current.icon size={16} aria-hidden="true" />
            <span className={styles.deviceLabel}>{current.label}</span>
            <ChevronDown size={13} aria-hidden="true" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownContent side={placement === 'above' ? 'top' : 'bottom'} align={placement === 'above' ? 'center' : 'end'}
          className={styles.deviceMenu} aria-label={`${label} options`} onCloseAutoFocus={event => {
            if (document.activeElement instanceof HTMLIFrameElement) event.preventDefault();
          }}>
          <DropdownMenu.RadioGroup value={current.id}>
            {viewportOptions.map(preset => (
              <DropdownMenu.RadioItem key={preset.id} value={preset.id} textValue={preset.label}
                className={`${menuStyles.menuItem} ${styles.deviceOption}`}
                onSelect={() => { if (preset.id !== current.id) onChange(preset.id); }}>
                <preset.icon size={16} aria-hidden="true" />
                <span>{preset.label}</span>
                <small>{preset.id !== 'responsive' && `${preset.w} × ${preset.h}`}</small>
                <DropdownMenu.ItemIndicator><Check size={15} aria-hidden="true" /></DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownContent>
      </DropdownMenu.Root>
    </div>
  );
}

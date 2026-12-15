'use client';

import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CaretDownIcon as ChevronDown } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { DeviceMobileIcon as Smartphone } from '@phosphor-icons/react/dist/ssr/DeviceMobile';
import { DeviceTabletIcon as Tablet } from '@phosphor-icons/react/dist/ssr/DeviceTablet';
import { LaptopIcon as Laptop } from '@phosphor-icons/react/dist/ssr/Laptop';
import { MonitorIcon as Monitor } from '@phosphor-icons/react/dist/ssr/Monitor';
import { Fragment, useEffect, useState } from 'react';
import { Button } from './arc/button';
import { DropdownContent, DropdownMenu, menuStyles } from './proto-menu';
import styles from './screens-board.module.css';

export type DeviceFrameKind = 'iphone' | 'android-phone' | 'android-medium' | 'ipad' | 'macbook';
export type ViewportCategory = 'responsive' | 'phone' | 'ipad' | 'macbook';

const responsivePresets = [
  { id: 'desktop', label: 'Desktop', w: 1440, h: 900, icon: Monitor, responsive: true, category: 'responsive' as const, deviceFrame: undefined },
  { id: 'tablet', label: 'Tablet', w: 768, h: 1024, icon: Tablet, responsive: true, category: 'responsive' as const, deviceFrame: undefined },
  { id: 'mobile', label: 'Mobile', w: 375, h: 812, icon: Smartphone, responsive: true, category: 'responsive' as const, deviceFrame: undefined },
] as const;

const devicePresets = [
  { id: 'iphone-18-pro', label: 'iPhone 18 Pro', w: 402, h: 874, icon: Smartphone, responsive: false, category: 'phone' as const, deviceFrame: 'iphone' as DeviceFrameKind },
  { id: 'iphone-18-pro-max', label: 'iPhone 18 Pro Max', w: 440, h: 956, icon: Smartphone, responsive: false, category: 'phone' as const, deviceFrame: 'iphone' as DeviceFrameKind },
  { id: 'android-compact', label: 'Android Compact', w: 412, h: 917, icon: Smartphone, responsive: false, category: 'phone' as const, deviceFrame: 'android-phone' as DeviceFrameKind },
  { id: 'android-medium', label: 'Android Medium', w: 700, h: 840, icon: Tablet, responsive: false, category: 'phone' as const, deviceFrame: 'android-medium' as DeviceFrameKind },
  { id: 'ipad-mini-8-3', label: 'iPad mini 8.3', w: 744, h: 1133, icon: Tablet, responsive: false, category: 'ipad' as const, deviceFrame: 'ipad' as DeviceFrameKind },
  { id: 'ipad-pro-11', label: 'iPad Pro 11"', w: 834, h: 1194, icon: Tablet, responsive: false, category: 'ipad' as const, deviceFrame: 'ipad' as DeviceFrameKind },
  { id: 'macbook-pro-14', label: 'MacBook Pro 14"', w: 1512, h: 982, icon: Laptop, responsive: false, category: 'macbook' as const, deviceFrame: 'macbook' as DeviceFrameKind },
] as const;

export const viewportOptions = [...responsivePresets, ...devicePresets] as const;
export type ViewportPreset = (typeof viewportOptions)[number];
export type ViewportId = ViewportPreset['id'];

const viewportGroups: ReadonlyArray<{ id: ViewportCategory; label: string; items: readonly ViewportPreset[] }> = [
  { id: 'responsive', label: 'Responsive', items: responsivePresets },
  { id: 'phone', label: 'Phone', items: devicePresets.filter(item => item.category === 'phone') },
  { id: 'ipad', label: 'iPad', items: devicePresets.filter(item => item.category === 'ipad') },
  { id: 'macbook', label: 'MacBook', items: devicePresets.filter(item => item.category === 'macbook') },
];

// Keep compatibility with board layouts saved using earlier numeric indexes or retired preset IDs.
const legacyIndexToId: readonly ViewportId[] = [
  'desktop',         // 0: responsive
  'tablet',          // 1: tablet
  'ipad-pro-11',     // 2: ipad-13
  'ipad-pro-11',     // 3: ipad-11
  'mobile',          // 4: mobile
  'iphone-18-pro',   // 5: iphone-16
  'iphone-18-pro',   // 6: iphone-17
  'android-compact', // 7: android-compact
];

const legacyIdMap: Record<string, ViewportId> = {
  responsive: 'desktop',
  'ipad-13': 'ipad-pro-11',
  'ipad-11': 'ipad-pro-11',
  'iphone-16': 'iphone-18-pro',
  'iphone-17': 'iphone-18-pro',
};

export function viewportPreset(id?: ViewportId | string | number): ViewportPreset {
  const resolvedId = typeof id === 'number'
    ? legacyIndexToId[id]
    : typeof id === 'string'
      ? (legacyIdMap[id] ?? id)
      : undefined;
  const preset = viewportOptions.find(item => item.id === resolvedId);
  return preset ?? viewportOptions[0];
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
            {viewportGroups.map((group, groupIndex) => (
              <Fragment key={group.id}>
                {groupIndex > 0 && <DropdownMenu.Separator className={menuStyles.menuSeparator} />}
                <DropdownMenu.Label className={styles.deviceGroupLabel}>{group.label}</DropdownMenu.Label>
                {group.items.map(preset => (
                  <DropdownMenu.RadioItem key={preset.id} value={preset.id} textValue={`${preset.label} ${preset.w} × ${preset.h}`}
                    className={`${menuStyles.menuItem} ${styles.deviceOption}`}
                    onSelect={() => { if (preset.id !== current.id) onChange(preset.id); }}>
                    <preset.icon size={16} aria-hidden="true" />
                    <span>{preset.label}</span>
                    <small>{`${preset.w} × ${preset.h}`}</small>
                    <DropdownMenu.ItemIndicator><Check size={15} aria-hidden="true" /></DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                ))}
              </Fragment>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownContent>
      </DropdownMenu.Root>
    </div>
  );
}

'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import styles from './device-mockup-frame.module.css';
import type { DeviceFrameKind, ViewportPreset } from './viewport-picker';

type ShellMetrics = {
  bezelTop: number;
  bezelRight: number;
  bezelBottom: number;
  bezelLeft: number;
  extraLeft: number;
  extraRight: number;
  extraBottom: number;
  screenRadius: number;
  screenBottomRadius?: number;
};

function shellMetricsFor(preset: ViewportPreset): ShellMetrics {
  switch (preset.deviceFrame) {
    case 'iphone':
      return {
        bezelTop: 15,
        bezelRight: 15,
        bezelBottom: 15,
        bezelLeft: 15,
        extraLeft: 4,
        extraRight: 4,
        extraBottom: 0,
        screenRadius: 50,
      };
    case 'android-phone':
      return {
        bezelTop: 13,
        bezelRight: 13,
        bezelBottom: 13,
        bezelLeft: 13,
        extraLeft: 0,
        extraRight: 4,
        extraBottom: 0,
        screenRadius: 38,
      };
    case 'android-medium':
      return {
        bezelTop: 18,
        bezelRight: 18,
        bezelBottom: 18,
        bezelLeft: 18,
        extraLeft: 0,
        extraRight: 4,
        extraBottom: 0,
        screenRadius: 24,
      };
    case 'ipad': {
      const bezel = preset.id === 'ipad-mini-8-3' ? 28 : 32;
      return {
        bezelTop: bezel,
        bezelRight: bezel,
        bezelBottom: bezel,
        bezelLeft: bezel,
        extraLeft: 0,
        extraRight: 4,
        extraBottom: 0,
        screenRadius: 20,
      };
    }
    case 'macbook':
      return {
        bezelTop: 22,
        bezelRight: 22,
        bezelBottom: 34,
        bezelLeft: 22,
        extraLeft: 136,
        extraRight: 136,
        extraBottom: 56,
        screenRadius: 16,
        screenBottomRadius: 4,
      };
    default:
      return {
        bezelTop: 0,
        bezelRight: 0,
        bezelBottom: 0,
        bezelLeft: 0,
        extraLeft: 0,
        extraRight: 0,
        extraBottom: 0,
        screenRadius: 8,
      };
  }
}

export function deviceOuterDimensions(preset: ViewportPreset): { width: number; height: number } {
  const m = shellMetricsFor(preset);
  return {
    width: preset.w + m.bezelLeft + m.bezelRight + m.extraLeft + m.extraRight,
    height: preset.h + m.bezelTop + m.bezelBottom + m.extraBottom,
  };
}

function HardwareChrome({ kind }: { kind: DeviceFrameKind }) {
  if (kind === 'iphone') {
    return (
      <>
        <span className={`${styles.hwButton} ${styles.iphoneActionBtn}`} aria-hidden="true" />
        <span className={`${styles.hwButton} ${styles.iphoneVolUp}`} aria-hidden="true" />
        <span className={`${styles.hwButton} ${styles.iphoneVolDown}`} aria-hidden="true" />
        <span className={`${styles.hwButton} ${styles.iphonePowerBtn}`} aria-hidden="true" />
      </>
    );
  }
  if (kind === 'android-phone' || kind === 'android-medium') {
    return (
      <>
        <span className={`${styles.hwButton} ${styles.androidVolRocker}`} aria-hidden="true" />
        <span className={`${styles.hwButton} ${styles.androidPowerBtn}`} aria-hidden="true" />
      </>
    );
  }
  if (kind === 'ipad') {
    return (
      <>
        <span className={`${styles.hwButton} ${styles.ipadTopPower}`} aria-hidden="true" />
        <span className={`${styles.hwButton} ${styles.ipadVolUp}`} aria-hidden="true" />
        <span className={`${styles.hwButton} ${styles.ipadVolDown}`} aria-hidden="true" />
        <div className={styles.ipadCameraArray} aria-hidden="true">
          <span className={styles.ipadSensorDot} />
          <span className={styles.ipadSensorWide} />
          <span className={styles.ipadCameraLens} />
          <span className={styles.ipadSensorSmall} />
          <span className={styles.ipadSensorDot} />
        </div>
      </>
    );
  }
  return null;
}

function ScreenOverlay({ kind }: { kind: DeviceFrameKind }) {
  if (kind === 'iphone') {
    return (
      <div className={styles.dynamicIsland} aria-hidden="true">
        <span className={styles.islandCamera} />
      </div>
    );
  }
  if (kind === 'android-phone') {
    return <div className={styles.punchHoleCamera} aria-hidden="true" />;
  }
  if (kind === 'android-medium') {
    return <div className={styles.androidMediumCamera} aria-hidden="true" />;
  }
  if (kind === 'macbook') {
    return (
      <div className={styles.macbookNotch} aria-hidden="true">
        <span className={styles.macbookCameraLens} />
      </div>
    );
  }
  return null;
}

type ResizeAxis = 'left' | 'right' | 'bottom' | 'corner';

const MIN_RESPONSIVE_W = 280;
const MIN_RESPONSIVE_H = 300;
const MOCKUP_STAGE_PADDING = 36;
const RESPONSIVE_STAGE_PADDING = 28;

export function PreviewDeviceStage({
  preset,
  frameClassName = '',
  children,
}: {
  preset: ViewportPreset;
  frameClassName?: string | undefined;
  children: (scale: number) => ReactNode;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [customSize, setCustomSize] = useState<{ w: number; h: number | null } | null>(null);
  const [draggingAxis, setDraggingAxis] = useState<ResizeAxis | null>(null);
  const dragRef = useRef<{
    axis: ResizeAxis;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    maxW: number;
    pointerId: number;
  } | null>(null);

  // Reset manual drag overrides whenever the user picks a different preset.
  useEffect(() => {
    setCustomSize(null);
    setDraggingAxis(null);
    dragRef.current = null;
  }, [preset.id]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageSize(prev =>
        Math.abs(prev.w - rect.width) < 1 && Math.abs(prev.h - rect.height) < 1
          ? prev
          : { w: rect.width, h: rect.height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // --- Mode 1: Realistic Hardware Device Mockup (Preview tab only) ---
  if (!preset.responsive && preset.deviceFrame) {
    const kind = preset.deviceFrame;
    const metrics = shellMetricsFor(preset);
    const outer = deviceOuterDimensions(preset);
    const availW = Math.max(240, stageSize.w - MOCKUP_STAGE_PADDING);
    const availH = Math.max(240, stageSize.h - MOCKUP_STAGE_PADDING);
    const scale = stageSize.w > 0 && stageSize.h > 0
      ? Math.max(0.18, Math.min(1, availW / outer.width, availH / outer.height))
      : 1;

    const scaledW = Math.round(outer.width * scale);
    const scaledH = Math.round(outer.height * scale);
    const bodyW = preset.w + metrics.bezelLeft + metrics.bezelRight;
    const bodyH = preset.h + metrics.bezelTop + metrics.bezelBottom;
    const outerRadius = metrics.screenRadius + metrics.bezelLeft;
    const bottomRadius = metrics.screenBottomRadius ?? metrics.screenRadius;

    return (
      <div
        ref={areaRef}
        className={styles.stageArea}
        data-mode="device"
        data-device={kind}
        role="region"
        aria-label={`${preset.label} preview`}
      >
        <div
          className={styles.deviceViewportSlot}
          style={{ width: scaledW, height: scaledH }}
          data-device-mockup={kind}
          data-device-id={preset.id}
        >
          <div
            className={styles.deviceScaledCanvas}
            style={{
              width: outer.width,
              height: outer.height,
              transform: `scale(${scale})`,
            }}
          >
            {kind === 'macbook' ? (
              <div className={styles.macbookAssembly} style={{ width: outer.width, height: outer.height }}>
                <div
                  className={styles.macbookLid}
                  style={{
                    width: bodyW,
                    height: bodyH,
                    padding: `${metrics.bezelTop}px ${metrics.bezelRight}px ${metrics.bezelBottom}px ${metrics.bezelLeft}px`,
                    borderRadius: `${outerRadius}px ${outerRadius}px 8px 8px`,
                  }}
                >
                  <div
                    className={`${frameClassName} ${styles.deviceScreen}`}
                    style={{
                      width: preset.w,
                      height: preset.h,
                      borderRadius: `${metrics.screenRadius}px ${metrics.screenRadius}px ${bottomRadius}px ${bottomRadius}px`,
                    }}
                  >
                    {children(scale)}
                    <ScreenOverlay kind={kind} />
                  </div>
                </div>
                <div className={styles.macbookDeck} style={{ width: outer.width }} aria-hidden="true">
                  <div className={styles.macbookNotchScoop} />
                  <div className={styles.macbookDeckLip} />
                  <span className={`${styles.macbookFoot} ${styles.macbookFootLeft}`} />
                  <span className={`${styles.macbookFoot} ${styles.macbookFootRight}`} />
                </div>
              </div>
            ) : (
              <div
                className={styles.handheldChassis}
                data-device={kind}
                style={{
                  width: bodyW,
                  height: bodyH,
                  marginLeft: metrics.extraLeft,
                  padding: `${metrics.bezelTop}px ${metrics.bezelRight}px ${metrics.bezelBottom}px ${metrics.bezelLeft}px`,
                  borderRadius: outerRadius,
                }}
              >
                <HardwareChrome kind={kind} />
                <div
                  className={`${frameClassName} ${styles.deviceScreen}`}
                  style={{
                    width: preset.w,
                    height: preset.h,
                    borderRadius: metrics.screenRadius,
                  }}
                >
                  {children(scale)}
                  <ScreenOverlay kind={kind} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- Mode 2: Responsive Resizable Viewport (Desktop / Tablet / Mobile) ---
  const isDesktopDefault = preset.id === 'desktop' && customSize === null;
  const availW = stageSize.w > 0 ? Math.max(MIN_RESPONSIVE_W, Math.floor(stageSize.w - RESPONSIVE_STAGE_PADDING)) : preset.w;
  const availH = stageSize.h > 0 ? Math.max(MIN_RESPONSIVE_H, Math.floor(stageSize.h - RESPONSIVE_STAGE_PADDING)) : preset.h;

  const effectiveW = Math.max(MIN_RESPONSIVE_W, Math.min(customSize?.w ?? preset.w, availW));
  const effectiveH = customSize?.h != null
    ? Math.max(MIN_RESPONSIVE_H, customSize.h)
    : preset.id === 'desktop'
      ? availH
      : Math.min(preset.h, availH);

  function startResize(axis: ResizeAxis, event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      axis,
      startX: event.clientX,
      startY: event.clientY,
      startW: effectiveW,
      startH: effectiveH,
      maxW: availW,
      pointerId: event.pointerId,
    };
    setDraggingAxis(axis);
  }

  function moveResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    let nextW = drag.startW;
    let nextH: number | null = customSize?.h ?? (preset.id === 'desktop' ? null : drag.startH);

    if (drag.axis === 'right' || drag.axis === 'corner') {
      nextW = Math.round(Math.max(MIN_RESPONSIVE_W, Math.min(drag.maxW, drag.startW + dx * 2)));
    } else if (drag.axis === 'left') {
      nextW = Math.round(Math.max(MIN_RESPONSIVE_W, Math.min(drag.maxW, drag.startW - dx * 2)));
    }
    if (drag.axis === 'bottom' || drag.axis === 'corner') {
      nextH = Math.round(Math.max(MIN_RESPONSIVE_H, Math.min(1800, drag.startH + dy)));
    }

    setCustomSize({ w: nextW, h: nextH });
  }

  function endResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDraggingAxis(null);
  }

  function handleKeyResize(axis: 'width' | 'height', event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === '0' || event.key === 'Home') {
      event.preventDefault();
      setCustomSize(null);
      return;
    }
    if (axis === 'width' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? step : -step;
      const nextW = Math.max(MIN_RESPONSIVE_W, Math.min(availW, effectiveW + delta));
      setCustomSize({ w: nextW, h: customSize?.h ?? null });
    } else if (axis === 'height' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? step : -step;
      const nextH = Math.max(MIN_RESPONSIVE_H, Math.min(1800, effectiveH + delta));
      setCustomSize({ w: effectiveW, h: nextH });
    }
  }

  const fillsDesktopEdge = isDesktopDefault && stageSize.w > 0 && stageSize.w <= preset.w + RESPONSIVE_STAGE_PADDING;

  return (
    <div
      ref={areaRef}
      className={styles.stageArea}
      data-mode="responsive"
      data-edge-flush={fillsDesktopEdge || undefined}
      data-dragging={draggingAxis ? 'true' : undefined}
    >
      <div
        className={styles.responsiveShell}
        style={
          fillsDesktopEdge
            ? { width: '100%', height: '100%' }
            : {
                width: stageSize.w > 0 ? effectiveW : `min(100%, ${preset.w}px)`,
                height: customSize?.h != null
                  ? effectiveH
                  : preset.id === 'desktop'
                    ? '100%'
                    : stageSize.h > 0
                      ? effectiveH
                      : `min(100%, ${preset.h}px)`,
              }
        }
      >
        <div className={`${frameClassName} ${styles.responsiveFrame}`}>
          {children(1)}
          {draggingAxis && <div className={styles.dragShield} aria-hidden="true" />}
        </div>

        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Resize preview width"
          aria-valuenow={effectiveW}
          aria-valuemin={MIN_RESPONSIVE_W}
          aria-valuemax={availW}
          title="Drag to resize width · Double-click to reset"
          className={`${styles.resizeHandle} ${styles.resizeLeft}`}
          onPointerDown={event => startResize('left', event)}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={() => setCustomSize(null)}
          onKeyDown={event => handleKeyResize('width', event)}
        >
          <span className={styles.handlePill} aria-hidden="true" />
        </div>

        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Resize preview width"
          aria-valuenow={effectiveW}
          aria-valuemin={MIN_RESPONSIVE_W}
          aria-valuemax={availW}
          title="Drag to resize width · Double-click to reset"
          className={`${styles.resizeHandle} ${styles.resizeRight}`}
          onPointerDown={event => startResize('right', event)}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={() => setCustomSize(null)}
          onKeyDown={event => handleKeyResize('width', event)}
        >
          <span className={styles.handlePill} aria-hidden="true" />
        </div>

        <div
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-label="Resize preview height"
          aria-valuenow={effectiveH}
          aria-valuemin={MIN_RESPONSIVE_H}
          aria-valuemax={1800}
          title="Drag to resize height · Double-click to reset"
          className={`${styles.resizeHandle} ${styles.resizeBottom}`}
          onPointerDown={event => startResize('bottom', event)}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={() => setCustomSize(null)}
          onKeyDown={event => handleKeyResize('height', event)}
        >
          <span className={styles.handlePillHorizontal} aria-hidden="true" />
        </div>

        <div
          aria-hidden="true"
          className={styles.resizeCorner}
          onPointerDown={event => startResize('corner', event)}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={() => setCustomSize(null)}
        />

        {draggingAxis && (
          <div className={styles.sizeReadout} role="status" aria-live="polite">
            {effectiveW} × {effectiveH}
          </div>
        )}
      </div>
    </div>
  );
}

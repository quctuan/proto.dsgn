/* Rare UI Prompt Box · Copyright (c) 2026 Swami Malode. See LICENSE.rare-ui. https://rareui.com */
'use client'

import {
    AnimatePresence,
    animate,
    motion,
    useMotionValue,
    useMotionValueEvent,
    useReducedMotion,
    useSpring,
    useTransform,
    type AnimationPlaybackControls,
    type Transition,
    type Variants,
} from 'motion/react'
import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { BorderBeam } from 'border-beam'

import styles from './prompt-box.module.css'

export type PromptEffort = {
    id: string
    label: string
    color?: string
}

export type PromptBoxStatus = 'idle' | 'streaming'

type RGB = [number, number, number]

const QUICK_EFFORT: PromptEffort = { id: 'quick', label: 'Quick' }

const DEFAULT_EFFORTS: PromptEffort[] = [
    QUICK_EFFORT,
    { id: 'think', label: 'Think', color: '#F5A524' },
    { id: 'deep', label: 'Think deeply', color: '#F2552C' },
]

const NEUTRAL: RGB = [134, 133, 147]
// a press shorter than this is a tap, so it sends at the first effort
const HOLD_DELAY = 180
const LEVEL_MS = 650
const LINE = 24
const MAX_HEIGHT = 192
const PLACEHOLDER_MS = 3200
// past this many words the text fades as one block instead of flying word by word
const MAX_WORDS = 80
const BEAM_DURATION_SECONDS = 7.2
const BLUE_BEAM_CSS = `
[data-beam="{id}"][data-active] {
  animation:
    beam-spin-{id} ${BEAM_DURATION_SECONDS}s linear infinite,
    beam-fade-in-{id} 0.9s ease-out forwards;
}
[data-beam="{id}"][data-fading] {
  animation:
    beam-spin-{id} ${BEAM_DURATION_SECONDS}s linear infinite,
    beam-fade-out-{id} 0.7s ease-out forwards;
}
[data-beam="{id}"][data-active]::after,
[data-beam="{id}"][data-fading]::after {
  background:
    conic-gradient(
      from var(--beam-angle-{id}),
      transparent 0%, transparent 52%,
      rgba(147, 197, 253, 0.14) 56%,
      rgba(96, 165, 250, 0.38) 60%,
      rgba(56, 189, 248, 0.68) 64%,
      rgba(186, 230, 253, 0.82) 66%,
      rgba(59, 130, 246, 0.68) 69%,
      rgba(37, 99, 235, 0.36) 73%,
      rgba(29, 78, 216, 0.14) 76%,
      transparent 80%, transparent 100%
    ),
    radial-gradient(ellipse 75px 40px at 33% -7.4%, rgb(13, 153, 255), transparent),
    radial-gradient(ellipse 65px 35px at 12% -5%, rgb(37, 99, 235), transparent),
    radial-gradient(ellipse 42px 70px at 2.1% 68.3%, rgb(59, 130, 246), transparent),
    radial-gradient(ellipse 24px 36px at 2.1% 68.3%, rgb(56, 189, 248), transparent),
    radial-gradient(ellipse 180px 32px at 74.4% 100%, rgb(29, 78, 216), transparent),
    radial-gradient(ellipse 90px 28px at 55% 100%, rgb(59, 130, 246), transparent),
    radial-gradient(ellipse 76px 32px at 93.9% 0%, rgb(96, 165, 250), transparent),
    radial-gradient(ellipse 30px 44px at 100% 27.1%, rgb(13, 153, 255), transparent),
    radial-gradient(ellipse 54px 48px at 100% 27.1%, rgb(37, 99, 235), transparent);
}
[data-beam="{id}"][data-active]::before,
[data-beam="{id}"][data-fading]::before {
  background:
    radial-gradient(ellipse 68px 36px at 33% -7.4%, rgba(13, 153, 255, 0.34), transparent),
    radial-gradient(ellipse 58px 32px at 12% -5%, rgba(37, 99, 235, 0.34), transparent),
    radial-gradient(ellipse 38px 63px at 2.1% 68.3%, rgba(59, 130, 246, 0.32), transparent),
    radial-gradient(ellipse 22px 32px at 2.1% 68.3%, rgba(56, 189, 248, 0.3), transparent),
    radial-gradient(ellipse 162px 29px at 74.4% 100%, rgba(29, 78, 216, 0.34), transparent),
    radial-gradient(ellipse 80px 24px at 55% 100%, rgba(59, 130, 246, 0.34), transparent),
    radial-gradient(ellipse 68px 29px at 93.9% 0%, rgba(96, 165, 250, 0.3), transparent),
    radial-gradient(ellipse 26px 40px at 100% 27.1%, rgba(13, 153, 255, 0.32), transparent),
    radial-gradient(ellipse 48px 43px at 100% 27.1%, rgba(37, 99, 235, 0.34), transparent);
  box-shadow: inset 0 0 10px 1px rgba(96, 165, 250, 0.22);
}
[data-beam="{id}"] [data-beam-bloom] {
  background: conic-gradient(
    from var(--beam-angle-{id}),
    transparent 0%, transparent 56%,
    rgba(37, 99, 235, 0.05) 60%,
    rgba(59, 130, 246, 0.14) 64%,
    rgba(13, 153, 255, 0.32) 67%,
    rgba(96, 165, 250, 0.6) 69.5%,
    rgba(186, 230, 253, 0.65) 70.5%,
    rgba(59, 130, 246, 0.36) 72%,
    rgba(37, 99, 235, 0.14) 75%,
    rgba(29, 78, 216, 0.04) 79%,
    transparent 83%
  );
}
`

const SWAP: Transition = { type: 'spring', duration: 0.45, bounce: 0.15 }
const GROW: Transition = { type: 'spring', duration: 0.4, bounce: 0.1 }
const SETTLE: Transition = { type: 'spring', duration: 0.7, bounce: 0 }
const INSTANT: Transition = { duration: 0 }
const LIFT = [0.32, 0.72, 0, 1] as const
// the words rise toward the thread above the box, where the sent message lands
const RISE = 32

const swapVariants: Variants = {
    enter: { y: 6, opacity: 0, filter: 'blur(4px)' },
    center: { y: 0, opacity: 1, filter: 'blur(0px)' },
    exit: { y: -6, opacity: 0, filter: 'blur(4px)' },
}

const iconVariants: Variants = {
    enter: { scale: 0.4, opacity: 0, filter: 'blur(4px)' },
    center: { scale: 1, opacity: 1, filter: 'blur(0px)' },
    exit: { scale: 0.4, opacity: 0, filter: 'blur(4px)' },
}

const toRgb = (color: string | undefined): RGB => {
    const hex = color?.trim().replace(/^#/, '') ?? ''
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    if (!/^[0-9a-f]{6}$/i.test(full)) {
        return NEUTRAL
    }
    const n = Number.parseInt(full, 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const rgba = ([r, g, b]: RGB, alpha: number) => `rgba(${r}, ${g}, ${b}, ${alpha})`

export type PromptBoxProps = Omit<React.ComponentProps<'div'>, 'onSubmit' | 'children' | 'defaultValue'> & {
    value?: string
    defaultValue?: string
    onValueChange?: (value: string) => void
    onSubmit?: (prompt: string, effort: PromptEffort) => boolean | void | Promise<boolean | void>
    status?: PromptBoxStatus
    onStop?: () => void
    efforts?: PromptEffort[]
    placeholder?: string | string[]
    hint?: React.ReactNode
    actions?: React.ReactNode
    leading?: React.ReactNode
    disabled?: boolean
    sendDisabled?: boolean
    beamStrength?: number
    hasAttachment?: boolean
    inputRef?: React.Ref<HTMLTextAreaElement>
    inputProps?: Omit<React.ComponentProps<'textarea'>, 'ref' | 'value' | 'defaultValue' | 'onChange' | 'disabled' | 'rows'>
}

type Ghost = { id: number; text: string; scroll: number; width: number; height: number }

// a release this far outside the button still counts, since the button shrinks while charging
const SLOP = 8

function PromptBox({
    value: valueProp,
    defaultValue = '',
    onValueChange,
    onSubmit,
    status = 'idle',
    onStop,
    efforts: effortsProp = DEFAULT_EFFORTS,
    placeholder = 'Ask anything',
    hint = 'Hold to think harder',
    actions,
    leading,
    disabled = false,
    sendDisabled = false,
    beamStrength = 0.72,
    hasAttachment = false,
    inputRef,
    inputProps,
    className,
    ...props
}: PromptBoxProps) {
    const reduced = !!useReducedMotion()
    const efforts = effortsProp.length ? effortsProp : DEFAULT_EFFORTS
    const top = efforts.length - 1
    const stops = efforts.map((effort) => toRgb(effort.color))
    const placeholders = Array.isArray(placeholder) ? placeholder : [placeholder]

    const [inner, setInner] = useState(defaultValue)
    const value = valueProp ?? inner
    const streaming = status === 'streaming'
    const canSend = !disabled && !sendDisabled && !streaming && (value.trim().length > 0 || hasAttachment)

    const fieldRef = useRef<HTMLDivElement>(null)
    const textareaRef = useRef<HTMLTextAreaElement>(null)
    const ghostRef = useRef<HTMLDivElement>(null)
    const iconRef = useRef<HTMLSpanElement>(null)
    const press = useRef<'key' | 'pointer' | null>(null)
    const holdTimer = useRef<number | undefined>(undefined)
    const charge = useRef<AnimationPlaybackControls | null>(null)
    const levelRef = useRef(0)
    const ghostCount = useRef(0)
    const stopPress = useRef(false)
    const pointered = useRef(false)
    const unlisten = useRef<(() => void) | null>(null)
    const submitting = useRef(false)

    const [charging, setCharging] = useState(false)
    const [focused, setFocused] = useState(false)
    const [level, setLevel] = useState(0)
    const [ghost, setGhost] = useState<Ghost | null>(null)
    const [sent, setSent] = useState<RGB>(NEUTRAL)
    const [placeholderIndex, setPlaceholderIndex] = useState(0)
    const [fieldWidth, setFieldWidth] = useState(0)

    const progress = useMotionValue(0)
    // steps per level rather than blending, so the button never shows a color the label hasn't reached
    const tint = useMotionValue(rgba(stops[0] ?? NEUTRAL, 1))
    const squeeze = useSpring(useTransform(progress, [0, top || 1], [1, 0.92]), { stiffness: 300, damping: 30 })
    const surface = useTransform(progress, (p) => {
        const t = top ? Math.min(Math.max(p / top, 0), 1) : 0
        return `${(1 - t) * 100}%`
    })
    const liquid = useTransform(progress, (p) => (p > 0.01 ? 1 : 0))

    const setValue = (next: string) => {
        if (valueProp === undefined) {
            setInner(next)
        }
        onValueChange?.(next)
    }

    useMotionValueEvent(progress, 'change', (p) => {
        const next = Math.max(0, Math.min(Math.floor(p + 0.001), top))
        if (next === levelRef.current) {
            return
        }
        if (next > levelRef.current && press.current && !reduced) {
            if (iconRef.current) {
                animate(iconRef.current, { scale: [1, 1.12, 1] }, { duration: 0.45, ease: 'easeInOut' })
            }
            navigator.vibrate?.(8)
        }
        if (next > levelRef.current) {
            animate(tint, rgba(stops[next] ?? NEUTRAL, 1), reduced ? INSTANT : { duration: 0.35, ease: 'easeOut' })
        }
        levelRef.current = next
        setLevel(next)
    })

    // the height stays put while words rise out, so the box doesn't shrink under them
    useLayoutEffect(() => {
        const el = textareaRef.current
        const field = fieldRef.current
        if (!el || !field || ghost) {
            return
        }
        el.style.height = '0px'
        const next = Math.min(Math.max(el.scrollHeight, LINE), MAX_HEIGHT)
        el.style.height = `${next}px`
        animate(field, { height: next }, reduced ? INSTANT : GROW)
    }, [value, ghost, fieldWidth, reduced])

    useEffect(() => {
        const field = fieldRef.current
        if (!field || typeof ResizeObserver === 'undefined') {
            return
        }
        const observer = new ResizeObserver(() => setFieldWidth(field.offsetWidth))
        observer.observe(field)
        return () => observer.disconnect()
    }, [])

    const rotating = placeholders.length > 1 && !value
    useEffect(() => {
        if (!rotating) {
            return
        }
        const id = window.setInterval(() => setPlaceholderIndex((i) => i + 1), PLACEHOLDER_MS)
        return () => window.clearInterval(id)
    }, [rotating])

    useEffect(
        () => () => {
            window.clearTimeout(holdTimer.current)
            charge.current?.stop()
            unlisten.current?.()
        },
        [],
    )

    useLayoutEffect(() => {
        const layer = ghostRef.current
        if (!ghost || !layer) {
            return
        }
        let cancelled = false
        const view = layer.getBoundingClientRect()
        const words = Array.from(layer.querySelectorAll<HTMLElement>('[data-word]')).filter((word) => {
            const box = word.getBoundingClientRect()
            const seen = box.bottom > view.top + RISE && box.top < view.bottom
            if (!seen) {
                word.style.visibility = 'hidden'
            }
            return seen
        })
        // the whole flight stays under half a second however long the prompt is
        const step = Math.min(0.03, 0.3 / Math.max(words.length, 1))
        const flights = words.length
            ? words.map((word, i) =>
                  animate(
                      word,
                      { y: -RISE, opacity: 0, filter: 'blur(4px)' },
                      { duration: 0.4, delay: i * step, ease: LIFT },
                  ),
              )
            : [animate(layer.firstElementChild ?? layer, { y: -8, opacity: 0, filter: 'blur(4px)' }, { duration: 0.35, ease: LIFT })]

        Promise.all(flights).then(() => {
            if (cancelled) {
                return
            }
            setGhost(null)
            if (iconRef.current) {
                animate(iconRef.current, { scale: [1, 1.25, 1] }, { duration: 0.35, ease: 'easeOut' })
            }
        })
        return () => {
            cancelled = true
            flights.forEach((flight) => flight.stop())
        }
    }, [ghost])

    const submit = async (effort: PromptEffort) => {
        const prompt = value.trim()
        if (!canSend || submitting.current) {
            return
        }
        submitting.current = true
        try {
            if (await onSubmit?.(prompt, effort) === false) return
        } finally {
            submitting.current = false
        }
        if (!reduced && prompt) {
            ghostCount.current += 1
            const el = textareaRef.current
            setGhost({
                id: ghostCount.current,
                text: value,
                scroll: el?.scrollTop ?? 0,
                width: el?.clientWidth ?? 0,
                height: fieldRef.current?.offsetHeight ?? LINE,
            })
        }
        setSent(toRgb(effort.color))
        setValue('')
    }

    const begin = (source: 'key' | 'pointer') => {
        if (!canSend || press.current || submitting.current) {
            return
        }
        press.current = source
        // window-wide, so escape cancels a mouse hold even when the textarea isn't focused
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                cancel()
            }
        }
        window.addEventListener('keydown', onKey)
        unlisten.current = () => window.removeEventListener('keydown', onKey)
        // a press during the drain after escape would otherwise start from, and tap-send at, the leftover level
        progress.jump(0)
        levelRef.current = 0
        setLevel(0)
        tint.set(rgba(stops[0] ?? NEUTRAL, 1))
        if (!top) {
            return
        }
        holdTimer.current = window.setTimeout(() => {
            setCharging(true)
            charge.current = animate(progress, top, { duration: (top * LEVEL_MS) / 1000, ease: 'linear' })
        }, HOLD_DELAY)
    }

    const settle = () => {
        press.current = null
        unlisten.current?.()
        unlisten.current = null
        window.clearTimeout(holdTimer.current)
        charge.current?.stop()
        setCharging(false)
        animate(progress, 0, reduced ? INSTANT : SETTLE)
    }

    const release = () => {
        if (!press.current) {
            return
        }
        const effort = efforts[Math.min(levelRef.current, top)] ?? QUICK_EFFORT
        settle()
        submit(effort)
    }

    const cancel = () => {
        if (press.current) {
            settle()
        }
    }

    const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        inputProps?.onKeyDown?.(event)
        if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) {
            return
        }
        event.preventDefault()
        if (!event.repeat) {
            begin('key')
        }
    }

    useImperativeHandle(inputRef, () => textareaRef.current as HTMLTextAreaElement, [])

    const tokens = ghost?.text.split(/(\s+)/) ?? []
    const flyWords = tokens.filter((token) => token.trim()).length <= MAX_WORDS
    const effort = efforts[Math.min(level, top)] ?? QUICK_EFFORT
    const ready = canSend || streaming

    const { onFocus: onRootFocus, onBlur: onRootBlur, ...restProps } = props

    return (
        <BorderBeam
            active={focused && !disabled && !reduced}
            size="md"
            colorVariant="ice"
            staticColors
            theme="dark"
            borderRadius={17}
            duration={BEAM_DURATION_SECONDS}
            strength={beamStrength}
            css={BLUE_BEAM_CSS}
            className={styles.beamWrap}
        >
        <div
            data-slot="prompt-box"
            data-status={status}
            data-focused={focused || undefined}
            data-charging={charging || undefined}
            data-disabled={disabled || undefined}
            className={[styles.root, className].filter(Boolean).join(" ")}
            onFocus={(event) => {
                onRootFocus?.(event)
                setFocused(true)
            }}
            onBlur={(event) => {
                onRootBlur?.(event)
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setFocused(false)
                }
            }}
            {...restProps}
        >
            {leading}
            <div className={styles.field}>
                <motion.div ref={fieldRef} className={styles.fieldInner} style={{ height: LINE }}>
                    <AnimatePresence initial={false}>
                        {!value && (
                            <motion.span
                                key="placeholder"
                                aria-hidden
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0, transition: INSTANT }}
                                transition={reduced ? INSTANT : { duration: 0.2, delay: ghost ? 0.25 : 0 }}
                                className={styles.placeholder}
                            >
                                <AnimatePresence initial={false} mode="popLayout">
                                    <motion.span
                                        key={placeholderIndex % placeholders.length}
                                        variants={swapVariants}
                                        initial="enter"
                                        animate="center"
                                        exit="exit"
                                        transition={reduced ? INSTANT : SWAP}
                                        className={styles.truncate}
                                    >
                                        {placeholders[placeholderIndex % placeholders.length]}
                                    </motion.span>
                                </AnimatePresence>
                            </motion.span>
                        )}
                    </AnimatePresence>
                    <textarea
                        aria-label={placeholders[0]}
                        {...inputProps}
                        ref={textareaRef}
                        data-slot="prompt-box-input"
                        rows={1}
                        value={value}
                        disabled={disabled}
                        onChange={(event) => setValue(event.target.value)}
                        onKeyDown={handleKeyDown}
                        onKeyUp={(event) => {
                            inputProps?.onKeyUp?.(event)
                            if (event.key === 'Enter') {
                                release()
                            }
                        }}
                        onBlur={(event) => {
                            inputProps?.onBlur?.(event)
                            if (press.current === 'key') {
                                cancel()
                            }
                        }}
                        style={{ ...inputProps?.style, height: LINE }}
                        className={[styles.input, inputProps?.className].filter(Boolean).join(" ")}
                    />
                </motion.div>

                {ghost && (
                    // clipped to what the textarea showed, plus headroom above for the rise
                    <div
                        key={ghost.id}
                        ref={ghostRef}
                        aria-hidden
                        className={styles.ghost}
                        style={{
                            top: 16 - (flyWords ? RISE : 0),
                            height: ghost.height + (flyWords ? RISE : 0),
                            paddingTop: flyWords ? RISE : 0,
                        }}
                    >
                        <div
                            className={styles.ghostText}
                            style={{ marginTop: -ghost.scroll, width: ghost.width || undefined }}
                        >
                            {flyWords
                                ? tokens.map((token, i) =>
                                      token.trim() ? (
                                          <span key={i} data-word className={styles.word}>
                                              {token}
                                          </span>
                                      ) : (
                                          token
                                      ),
                                  )
                                : ghost.text}
                        </div>
                    </div>
                )}
            </div>

            <div className={styles.actions}>
                <div data-slot="prompt-box-actions" className={styles.actionsStart}>
                    {actions}
                </div>

                {/* only the effort is announced; the hint repeats the button's label and would speak on every first keystroke */}
                <span aria-live="polite" className={styles.screenReader}>
                    {charging ? effort.label : ''}
                </span>
                <span aria-hidden className={styles.hint}>
                    {/* the span collapses once its only child pops out, so a left anchor would fling the exit over the button */}
                    <AnimatePresence initial={false} mode="popLayout" anchorX="right">
                        {charging ? (
                            <motion.span
                                key="effort"
                                variants={swapVariants}
                                initial="enter"
                                animate="center"
                                exit="exit"
                                transition={reduced ? INSTANT : SWAP}
                                data-slot="prompt-box-effort"
                                className={styles.levels}
                            >
                                <span
                                    aria-hidden
                                    className={styles.bars}
                                    style={{ color: effort.color ?? rgba(NEUTRAL, 1) }}
                                >
                                    {efforts.map((item, i) => (
                                        <motion.span
                                            key={item.id}
                                            className={styles.bar}
                                            style={{ height: 5 + (7 * i) / Math.max(top, 1) }}
                                            initial={false}
                                            animate={i <= level ? { opacity: 1, scaleY: 1 } : { opacity: 0.2, scaleY: 0.7 }}
                                            transition={reduced ? INSTANT : SWAP}
                                        />
                                    ))}
                                </span>
                                <span className={styles.grid}>
                                    <AnimatePresence initial={false} mode="popLayout">
                                        <motion.span
                                            key={effort.id}
                                            variants={swapVariants}
                                            initial="enter"
                                            animate="center"
                                            exit="exit"
                                            transition={reduced ? INSTANT : SWAP}
                                        >
                                            {effort.label}
                                        </motion.span>
                                    </AnimatePresence>
                                </span>
                            </motion.span>
                        ) : (
                            hint &&
                            canSend &&
                            top > 0 && (
                                <motion.span
                                    key="hint"
                                    variants={swapVariants}
                                    initial="enter"
                                    animate="center"
                                    exit="exit"
                                    transition={reduced ? INSTANT : SWAP}
                                    className={styles.hintText}
                                >
                                    {hint}
                                </motion.span>
                            )
                        )}
                    </AnimatePresence>
                </span>

                <div className={styles.sendWrap}>
                    <AnimatePresence>
                        {streaming && (
                            <motion.span
                                key="spinner"
                                aria-hidden
                                className={styles.ring}
                                style={{
                                    background: `conic-gradient(from 0deg, ${rgba(sent, 0)} 0%, ${rgba(sent, 0)} 35%, ${rgba(sent, 1)} 100%)`,
                                    mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))',
                                    WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))',
                                }}
                                initial={{ opacity: 0, scale: 0.85 }}
                                animate={reduced ? { opacity: 1, scale: 1 } : { opacity: 1, scale: 1, rotate: 360 }}
                                exit={{ opacity: 0, scale: 0.85 }}
                                transition={{
                                    opacity: { duration: 0.3 },
                                    scale: SWAP,
                                    rotate: { duration: 1.1, ease: 'linear', repeat: Infinity },
                                }}
                            />
                        )}
                    </AnimatePresence>

                    <motion.button
                        type="button"
                        data-slot="prompt-box-button"
                        disabled={!ready}
                        aria-label={streaming ? 'Stop' : top ? 'Send, hold to think harder' : 'Send message'}
                        style={{ scale: squeeze }}
                        // keeps focus in the textarea, so a press doesn't blur it and drop the charge
                        onMouseDown={(event) => event.preventDefault()}
                        onContextMenu={(event) => event.preventDefault()}
                        onPointerDown={(event) => {
                            if (event.button !== 0) {
                                return
                            }
                            pointered.current = true
                            stopPress.current = streaming
                            if (streaming) {
                                return
                            }
                            event.currentTarget.setPointerCapture(event.pointerId)
                            begin('pointer')
                        }}
                        onPointerUp={(event) => {
                            if (press.current !== 'pointer') {
                                return
                            }
                            const box = event.currentTarget.getBoundingClientRect()
                            const inside =
                                event.clientX >= box.left - SLOP &&
                                event.clientX <= box.right + SLOP &&
                                event.clientY >= box.top - SLOP &&
                                event.clientY <= box.bottom + SLOP
                            if (inside) {
                                release()
                            } else {
                                cancel()
                            }
                        }}
                        onPointerCancel={cancel}
                        // a mouse press can end with the button disabled and no click to clear the flag
                        onKeyDown={() => {
                            pointered.current = false
                        }}
                        onClick={() => {
                            const fromPointer = pointered.current
                            pointered.current = false
                            // keyboard, screen readers and synthetic clicks arrive without a pointer press
                            if (!fromPointer) {
                                if (streaming) {
                                    onStop?.()
                                } else {
                                    submit(efforts[0] ?? QUICK_EFFORT)
                                }
                            } else if (stopPress.current && streaming) {
                                // the click after a send lands on the stop button, so only a press that began while streaming stops
                                stopPress.current = false
                                onStop?.()
                            }
                        }}
                        className={styles.send}
                    >
                        <motion.span
                            aria-hidden
                            className={styles.liquid}
                            style={{ y: surface, opacity: liquid, backgroundColor: tint, color: tint }}
                        >
                            <motion.svg
                                viewBox="0 0 72 6"
                                className={styles.wave}
                                animate={charging && !reduced ? { x: [0, -36] } : { x: 0 }}
                                transition={charging && !reduced ? { duration: 1.6, ease: 'linear', repeat: Infinity } : INSTANT}
                            >
                                <path
                                    d="M0 3 Q4.5 0.5 9 3 T18 3 T27 3 T36 3 T45 3 T54 3 T63 3 T72 3 V6 H0 Z"
                                    fill="currentColor"
                                />
                            </motion.svg>
                        </motion.span>
                        <motion.span
                            ref={iconRef}
                            // stays dark until the fill reaches it, or it vanishes on the white dark-mode button
                            className={styles.icon}
                        >
                            {/* both icons share one cell; popLayout mismeasures svgs and drops the square low */}
                            <AnimatePresence initial={false}>
                                <motion.svg
                                    key={streaming ? 'stop' : 'send'}
                                    viewBox="0 0 24 24"
                                    width={18}
                                    height={18}
                                    className={styles.glyph}
                                    variants={iconVariants}
                                    initial={reduced ? false : 'enter'}
                                    animate="center"
                                    exit="exit"
                                    transition={reduced ? INSTANT : SWAP}
                                >
                                    {streaming ? (
                                        <motion.rect
                                            x={7}
                                            y={7}
                                            width={10}
                                            height={10}
                                            rx={2.5}
                                            fill="currentColor"
                                            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                                            animate={reduced ? undefined : { scale: [1, 0.8, 1] }}
                                            transition={{ duration: 1.8, ease: 'easeInOut', repeat: Infinity }}
                                        />
                                    ) : (
                                        <path
                                            d="M12 19V5M5.5 11.5L12 5l6.5 6.5"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth={2.25}
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />
                                    )}
                                </motion.svg>
                            </AnimatePresence>
                        </motion.span>
                    </motion.button>
                </div>
            </div>
        </div>
        </BorderBeam>
    )
}

export { PromptBox }
export default PromptBox

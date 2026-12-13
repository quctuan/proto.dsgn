import { forwardRef, useRef, type ComponentProps, type ElementType } from 'react';

interface MockMotionValue<T> {
  __isMotionValue: true;
  get(): T;
  set(next: T): void;
  jump(next: T): void;
}

function isMockMotionValue(value: unknown): value is MockMotionValue<unknown> {
  return typeof value === 'object' && value !== null && '__isMotionValue' in value;
}

function AnimatePresence({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

// Surfaces the reduced-motion preference to tests. Real motion/react uses this
// to gate transform animations on the OS `prefers-reduced-motion` setting; the
// mock just exposes the configured value so wiring can be asserted.
function MotionConfig({
  reducedMotion,
  children,
}: {
  reducedMotion?: 'always' | 'never' | 'user';
  children?: React.ReactNode;
}) {
  return <div data-testid="motion-config" data-reduced-motion={reducedMotion}>{children}</div>;
}

// One stable component identity per intrinsic tag. Without this cache the
// proxy minted a fresh `forwardRef` on every `motion.div` access, so every
// render of a component that renders `<motion.div>` handed React a NEW element
// type — React then unmounted and remounted the whole subtree and replaced its
// DOM nodes. Any test that awaited `findBy*` inside a motion subtree and then
// fired an event on the returned node raced that remount and clicked a
// detached element (observed: App.connectors first-run share banner).
const componentCache = new Map<string, ReturnType<typeof forwardRef>>();

const motionHandler: ProxyHandler<object> = {
  get(_target, prop: string) {
    const cached = componentCache.get(prop);
    if (cached) return cached;
    const Component = forwardRef<unknown, ComponentProps<ElementType>>((props, ref) => {
      const {
        variants: _variants,
        initial: _initial,
        animate: _animate,
        exit: _exit,
        whileHover: _whileHover,
        whileTap: _whileTap,
        transition: _transition,
        layout: _layout,
        layoutId: _layoutId,
        custom: _custom,
        style,
        ...rest
      } = props as Record<string, unknown>;
      let resolvedStyle: Record<string, unknown> | undefined;
      if (style && typeof style === 'object') {
        resolvedStyle = {};
        for (const [k, v] of Object.entries(style as Record<string, unknown>)) {
          resolvedStyle[k] = isMockMotionValue(v) ? v.get() : v;
        }
      }
      const Tag = prop as ElementType;
      return <Tag ref={ref} style={resolvedStyle} {...rest} />;
    });
    Component.displayName = `motion.${prop}`;
    componentCache.set(prop, Component);
    return Component;
  },
};

const motion = new Proxy({}, motionHandler);

// jsdom has no matchMedia; components under test always see "no reduced
// motion" so their full animation props stay assertable.
function useReducedMotion(): boolean {
  return false;
}

function useIsPresent(): boolean {
  return true;
}

function useMotionValue<T>(initial: T): MockMotionValue<T> {
  const ref = useRef<MockMotionValue<T> | null>(null);
  if (!ref.current) {
    let current = initial;
    ref.current = {
      __isMotionValue: true,
      get: () => current,
      set: (next: T) => {
        current = next;
      },
      jump: (next: T) => {
        current = next;
      },
    };
  }
  return ref.current;
}

function animate<T>(
  target: MockMotionValue<T> | unknown,
  next: T,
  options?: { onComplete?: () => void },
) {
  if (isMockMotionValue(target)) {
    target.set(next);
  }
  options?.onComplete?.();
  return { stop() {} };
}

function useSpring<T>(source: MockMotionValue<T> | T): MockMotionValue<T> {
  const initial = isMockMotionValue(source) ? (source.get() as T) : source;
  return useMotionValue(initial);
}

function useVelocity(_source: MockMotionValue<number>): MockMotionValue<number> {
  return useMotionValue(0);
}

function useTransform<T, R>(
  source: MockMotionValue<T> | MockMotionValue<T>[],
  transformerOrInput: ((value: T) => R) | ((values: T[]) => R) | T[],
  output?: R[],
): MockMotionValue<R> {
  const val = Array.isArray(source) ? source.map((item) => item.get()) : source.get();
  const resolved =
    typeof transformerOrInput === 'function'
      ? (transformerOrInput as (v: unknown) => R)(val)
      : (output?.[0] as R);
  return useMotionValue(resolved);
}

function useMotionValueEvent<T>(
  _value: MockMotionValue<T>,
  _event: string,
  _callback: (latest: T) => void,
) {}

export {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useIsPresent,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
};

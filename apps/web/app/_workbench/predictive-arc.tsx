'use client';

import { useEffect, useRef } from 'react';

// Originkit Predictive Arc, Custom Style settings supplied for Proto.
const fragment = `
  precision highp float;
  uniform vec2 resolution;
  uniform vec2 pointer;
  uniform float influence;
  uniform float time;

  void main() {
    const vec3 background = vec3(3., 3., 3.) / 255.;
    const vec3 base = vec3(0., 112., 255.) / 255.;
    const vec3 accent = vec3(152., 173., 255.) / 255.;
    const vec3 highlight = vec3(0., 217., 255.) / 255.;
    float cellSize = min(resolution.x, resolution.y) / 240.;
    vec2 grid = gl_FragCoord.xy / cellSize;
    vec2 uv = (floor(grid) + .5) * cellSize / resolution;
    float horizontal = uv.x * 2. - 1.;
    float arch = -.035 + (1. - horizontal * horizontal) * .034;
    float dx = (uv.x - pointer.x) / .236;
    arch += (pointer.y - arch) * exp(-dx * dx) * influence * .34;

    float distanceToArch = (uv.y - arch) / .206;
    float band = exp(-distanceToArch * distanceToArch * 1.7);
    float waves = .36 + .36 * sin(uv.x * 16. + uv.y * 9. - time * 1.25)
      * cos(uv.x * 4. - uv.y * 10. + time * .53);
    float power = band * (.24 + waves * .76);
    vec3 ink = mix(base, accent, smoothstep(.17, .64, power));
    ink = mix(ink, highlight, smoothstep(.65, .95, power));
    vec2 offset = abs(fract(grid) - .5);
    float square = 1. - smoothstep(.15, .28, max(offset.x, offset.y));
    gl_FragColor = vec4(mix(background, ink, square * power * .92), 1.);
  }
`;

function createArcRenderer(gl: WebGLRenderingContext) {
  const vertex = gl.createShader(gl.VERTEX_SHADER);
  const pixels = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram();
  const triangle = gl.createBuffer();
  const dispose = () => {
    gl.deleteShader(vertex);
    gl.deleteShader(pixels);
    gl.deleteProgram(program);
    gl.deleteBuffer(triangle);
  };
  if (!vertex || !pixels || !program || !triangle) {
    dispose();
    return null;
  }
  gl.shaderSource(vertex, 'attribute vec2 point; void main() { gl_Position = vec4(point, 0., 1.); }');
  gl.shaderSource(pixels, fragment);
  gl.compileShader(vertex);
  gl.compileShader(pixels);
  gl.attachShader(program, vertex);
  gl.attachShader(program, pixels);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return null;
  }

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, 'point');
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
  const resolution = gl.getUniformLocation(program, 'resolution');
  const pointer = gl.getUniformLocation(program, 'pointer');
  const influence = gl.getUniformLocation(program, 'influence');
  const time = gl.getUniformLocation(program, 'time');

  return {
    draw(seconds: number, x: number, y: number, pull: number) {
      if (!gl.drawingBufferWidth || !gl.drawingBufferHeight) return;
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform2f(resolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform2f(pointer, x, y);
      gl.uniform1f(influence, pull);
      gl.uniform1f(time, seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose,
  };
}

export function PredictiveArc({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return;
    const renderer = createArcRenderer(gl);
    if (!renderer) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const pointer = { x: 0, y: 0, active: false };
    let influence = 0;
    let time = 0;
    let lastFrame = 0;
    let frame = 0;

    const tick = (now: number) => {
      if (now - lastFrame >= 32) {
        time += Math.min(50, now - lastFrame) / 1000;
        lastFrame = now;
        influence += ((pointer.active ? 1 : 0) - influence) * .12;
        renderer.draw(time, pointer.x, pointer.y, influence);
      }
      frame = window.requestAnimationFrame(tick);
    };
    const syncMotion = () => {
      window.cancelAnimationFrame(frame);
      if (motion.matches) {
        influence = 0;
        renderer.draw(0, pointer.x, pointer.y, 0);
      } else if (!document.hidden && !gl.isContextLost()) {
        lastFrame = performance.now();
        frame = window.requestAnimationFrame(tick);
      }
    };
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5, 1800 / Math.max(width, height, 1));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      renderer.draw(motion.matches ? 0 : time, pointer.x, pointer.y, influence);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || motion.matches) return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = (event.clientX - rect.left) / rect.width;
      pointer.y = 1 - (event.clientY - rect.top) / rect.height;
      pointer.active = pointer.x >= 0 && pointer.x <= 1 && pointer.y >= 0 && pointer.y <= 1;
    };
    const leave = () => { pointer.active = false; };
    const contextLost = () => {
      window.cancelAnimationFrame(frame);
      delete canvas.dataset.arcReady;
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    canvas.dataset.arcReady = '';
    syncMotion();
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('blur', leave);
    document.documentElement.addEventListener('pointerleave', leave);
    document.addEventListener('visibilitychange', syncMotion);
    motion.addEventListener('change', syncMotion);
    canvas.addEventListener('webglcontextlost', contextLost);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.dispose();
      delete canvas.dataset.arcReady;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('blur', leave);
      document.documentElement.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', syncMotion);
      motion.removeEventListener('change', syncMotion);
      canvas.removeEventListener('webglcontextlost', contextLost);
    };
  }, []);

  return <div className={className} aria-hidden="true">
    <canvas ref={canvasRef} data-predictive-arc="" />
  </div>;
}

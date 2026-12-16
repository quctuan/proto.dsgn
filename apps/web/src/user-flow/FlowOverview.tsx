import { useReactFlow, useStore, useViewport } from '@xyflow/react';
import type { Box } from './journey';
import styles from './user-flow.module.css';

export function FlowOverview({ boxes, paths }: { boxes: Box[]; paths: string[] }) {
  const { x, y, zoom } = useViewport();
  const width = useStore(state => state.width) / zoom;
  const height = useStore(state => state.height) / zoom;
  const { setCenter } = useReactFlow();
  const left = Math.min(...boxes.map(b => b.x)) - 80;
  const top = Math.min(...boxes.map(b => b.y)) - 80;
  const w = Math.max(...boxes.map(b => b.x + b.width)) + 80 - left;
  const h = Math.max(...boxes.map(b => b.y + b.height)) + 80 - top;
  function pan(event: React.PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    void setCenter(point.x, point.y, { zoom });
  }
  return <svg className={styles.overview + ' nopan nodrag'} viewBox={[left, top, w, h].join(' ')}
    role="group" aria-label="Flow minimap" tabIndex={0}
    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pan(event); }}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pan(event); }}
    onKeyDown={event => {
      const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
      const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
      if (!dx && !dy) return;
      event.preventDefault();
      event.stopPropagation();
      void setCenter(-x / zoom + width * (.5 + dx / 4), -y / zoom + height * (.5 + dy / 4), { zoom });
    }}>
    {paths.map((d, i) => <path key={i} d={d} fill="none" stroke="currentColor" opacity=".25" vectorEffect="non-scaling-stroke" />)}
    {boxes.map((b, i) => <rect key={i} {...b} rx="36" fill="currentColor" opacity=".55" />)}
    <rect x={-x / zoom} y={-y / zoom} width={width} height={height} rx="24" stroke="currentColor"
      fill="currentColor" fillOpacity=".09" vectorEffect="non-scaling-stroke" />
  </svg>;
}

import type { Metadata } from 'next';
import { CanvasV2Playground } from '../../src/canvas-v2/CanvasV2Playground';

export const metadata: Metadata = {
  title: 'Canvas v2 Playground — proto.dsgn',
};

export default function CanvasV2DemoPage() {
  return <CanvasV2Playground />;
}

import * as esbuild from 'esbuild';
import { expect, it } from 'vitest';
import { bundlePreviewProject } from '../src';

async function build(source: string, entryFile = 'src/App.tsx') {
  const files = { [entryFile]: source, 'src/Plan.tsx': 'export default function Plan(){return <p>Data</p>}' };
  const result = await bundlePreviewProject({ files, entryFile, esbuild: esbuild as never });
  expect(result.error).toBeUndefined();
  expect(files[entryFile]).toBe(source);
  return result;
}

it.each([
  'export default function App(){return <button>Mua ngay</button>}',
  'export const App = () => <div/>',
  "export { default } from './Plan'",
  "import {memo} from 'react'; export default memo(() => <div/>)",
])('mounts a component-only entry without editing saved files: %s', async source => {
  const result = await build(source);
  expect(result.jsCode).toContain('react-dom@18.3.1/client');
  expect(result.jsCode).toContain('.render(');
  expect(result.instrumentedFiles).not.toHaveProperty('__proto_preview_root__.tsx');
});

it('preserves an explicit mount even alongside a default export', async () => {
  const result = await build("import {createRoot as mount} from 'react-dom/client'; export default function App(){return <div/>} mount(document.getElementById('root')!).render(<App/>);");
  expect(result.jsCode?.match(/\.render\(/g)).toHaveLength(1);
});

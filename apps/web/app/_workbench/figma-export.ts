type Frame = { revision: number; name: string; width: number; height: number };

let converter: Promise<ReturnType<typeof import('@figit/dom-to-figma')['createFigmaConverter']>> | undefined;
// Reloaded iframes get a new Document and release the previous cache.
const cache = new WeakMap<Document, Map<string, Promise<Blob>>>();

export function prepareFigmaFrame(frame: HTMLIFrameElement, { revision, name, width, height }: Frame) {
  const doc = frame.contentDocument;
  if (!doc?.body || doc.URL !== 'about:srcdoc') return Promise.reject(new Error('Screen is still loading.'));
  const key = JSON.stringify([name, revision, width, height]);
  const entries = cache.get(doc) ?? new Map<string, Promise<Blob>>();
  const cached = entries.get(key);
  if (cached) return cached;

  converter ??= import('@figit/dom-to-figma').then(({ createFigmaConverter }) => createFigmaConverter()).catch(error => {
    converter = undefined;
    throw error;
  });

  const payload = converter.then(async figma => {
    await doc.fonts.ready;
    if (frame.contentDocument !== doc || frame.clientWidth !== width || frame.clientHeight !== height) {
      throw new Error('Screen changed during export.');
    }
    const result = await figma.convert({ element: doc.body, name, width, height });
    return new Blob([result.toClipboardHtml()], { type: 'text/html' });
  });
  entries.set(key, payload);
  cache.set(doc, entries);
  void payload.catch(() => entries.delete(key));
  return payload;
}

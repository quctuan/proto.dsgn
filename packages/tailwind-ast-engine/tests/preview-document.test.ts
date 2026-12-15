import { describe, expect, it } from 'vitest';
import { buildPreviewHtmlDocument } from '../src';

describe('buildPreviewHtmlDocument', () => {
  it('hides every scrollbar in the preview document while keeping scrolling enabled', () => {
    const html = buildPreviewHtmlDocument({ jsCode: '' });
    expect(html).toContain('data-od-hide-scrollbars');
    expect(html).toContain('scrollbar-width:none!important');
    expect(html).toContain('*::-webkit-scrollbar{display:none!important');
    // Hiding must not disable scrolling itself.
    expect(html).not.toContain('overflow:hidden');
    // Script navigations are reported to the host instead of resolving
    // against the embedding page inside srcdoc.
    expect(html).toContain('data-od-preview-navigation-bridge');
    expect(html).toContain('od:preview-navigation');
    expect(html).toContain('od:preview-navigation-ack');
    // Storage shim keeps isolated previews from crashing on storage access.
    expect(html).toContain('data-od-storage-shim');
  });
});

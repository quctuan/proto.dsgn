import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from '@babel/parser';
import { expect, it } from 'vitest';
import { importLocalDesignSystemProject } from '../../src/design-systems/import.js';
import { stageRuntime, seedApplication } from '../../src/design-systems/import-runtime.js';

it('resolves Swift scopes, stages only supported views and preserves colliding artwork', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'swift-test-'));
  try {
    const src = path.join(root, 'src');
    for (const name of ['one', 'two']) {
      const dir = path.join(src, 'Assets.xcassets', name + '.imageset');
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'icon.png'), name);
    }
    await writeFile(
      path.join(src, 'Theme.swift'),
      `import SwiftUI
enum Background {
 case .brand_strong: return Brand.s500
}
enum Content {
 case .neutral_strong: return Gray.s500
}
enum Brand {
 static let s500 = Color(hex: "#3079FF")
}
enum Gray {
 static let s500 = Color(hex: "#858C93")
}
enum SUISpacing: CGFloat {
 case x4 = 4, x8 = 8
}
struct SUIButton: View {}
struct CustomView: View {}`,
    );
    const result = await importLocalDesignSystemProject(src, path.join(root, 'out'));
    const css = await readFile(path.join(result.dir, 'tokens.source.css'), 'utf8');
    expect(css).toContain('--background-brand-strong: #3079FF');
    expect(css).toContain('--content-neutral-strong: #858C93');
    expect(css).toContain('--spacing-x8: 8px');
    expect(result.files).toContain('assets/icon-2.png');
    const runtime = await stageRuntime(result.dir, {});
    expect(runtime?.hint).toContain('SUIButton');
    expect(runtime?.hint).not.toContain('CustomView');
    parse(Object.values(runtime!.additions)[0]!, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('exports both starters for the V5 library without copying project scripts', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vnpt-starter-'));
  try {
    const src = path.join(root, 'src');
    const core = path.join(src, 'Sources/DesignSystem/Core');
    await mkdir(core, { recursive: true });
    await writeFile(path.join(core, 'SUIEnvironment.swift'), `import SwiftUI
enum Background {
 case .brand_strong: return Color(hex: "#3079FF")
}
enum Content {
 case .neutral_strong: return Color(hex: "#34404B")
}
enum SUIFontSize: CGFloat {
 case md = 16
}
struct SUIButton: View {}
struct SUICheckbox: View {}
struct SUIStatusChip: View {}
struct SUILineProgress: View {}
struct SUITag: View {}
struct SUIStatusDot: View {}
struct SUIRadioOption: View {}
struct SUIBottomSheetList: View {}`);
    await writeFile(path.join(core, 'build.sh'), 'exit 1');
    const result = await importLocalDesignSystemProject(src, path.join(root, 'out'));
    expect(result.files).toContain('Native/App/ProtoSandboxApp.swift');
    expect(result.files).toContain('Native/ProtoSandbox.xcodeproj/project.pbxproj');
    expect(result.files).not.toContain('Native/App/Core/build.sh');
    expect(result.files).toContain('Web/main.tsx');
    const runtime = await stageRuntime(result.dir, {});
    expect(seedApplication(runtime!)).toEqual({});
    expect(Object.keys(runtime!.additions)).toEqual([runtime!.base+'swift-ui.tsx']);
    const source = runtime!.additions[runtime!.base+'swift-ui.tsx']!;
    parse(source, {sourceType:'module',plugins:['jsx','typescript']});
    for (const name of ['SUIStatusChip','SUILineProgress','SUITag','SUIStatusDot']) {
      expect(source).toContain('export function '+name);
    }
    expect(runtime!.hint).not.toContain('Payment.tsx');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

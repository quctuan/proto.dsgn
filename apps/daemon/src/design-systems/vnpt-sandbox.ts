import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SourceFileEntry } from './import-runtime.js';
import type { scanSwift } from './swift-import.js';

type SwiftScan = Awaited<ReturnType<typeof scanSwift>>;
const accounts = [
  { title: 'Nhà riêng', amount: '220.000 ₫' },
  { title: 'Nhà bố mẹ', amount: '180.000 ₫' },
];

export function supportsVnpt(scan: SwiftScan) {
  return (
    ['SUIButton', 'SUICheckbox', 'SUIRadioOption', 'SUIBottomSheetList'].every((name) => scan.views.has(name)) &&
    ['--background-brand-strong', '--content-neutral-strong', '--font-size-md'].every((name) =>
      scan.tokens.some((t) => t.name === name),
    )
  );
}

// The starter is copied only for empty Pages. Subsequent edits belong to the Page.
export const webStarter = `import * as React from 'react';
import { SUIButton, SUICheckbox, SUIRadioOption, SUIBottomSheetList, swiftTokens as t } from '@/components/ui/proto-source/swift-ui';
const accounts = ${JSON.stringify(accounts)};
export default function App() {
  const [sheet, setSheet] = React.useState(false);
  const [selected, select] = React.useState(0);
  const [bank, setBank] = React.useState(false);
  const [remind, setRemind] = React.useState(false);
  const [paid, pay] = React.useState(false);
  const account = accounts[selected]!;
  return <main lang="vi" style={{maxWidth:420,margin:'auto',padding:20,boxSizing:'border-box',background:t['--background-neutral-white'],color:t['--content-neutral-strong'],fontFamily:'-apple-system,system-ui',fontSize:t['--font-size-md']}}>
    <strong>Internet gia đình</strong>
    <h1 aria-live="polite" style={{fontSize:t['--font-size-xl2'],marginBlock:24}}>{paid?'Đã thanh toán thử':'Thanh toán cước'}</h1>
    <SUIButton disabled={paid} variant="defaultSecondary" size="medium" onClick={()=>setSheet(true)}>{account.title}</SUIButton>
    <section style={{background:t['--background-brand-light'],borderRadius:t['--radius-x16'],padding:20,marginBlock:24}}>
      <div>Cước tháng 12</div><strong style={{fontSize:t['--font-size-xl4']}}>{account.amount}</strong>
    </section>
    {['Ví VNPT Money','Thẻ ngân hàng'].map((label,i)=><label key={label} style={{display:'flex',gap:12,alignItems:'center',minHeight:52}}>
      <SUIRadioOption name="payment" disabled={paid} checked={bank===Boolean(i)} onChange={()=>setBank(Boolean(i))}/>{label}
    </label>)}
    <label style={{display:'flex',gap:12,alignItems:'center',minHeight:52,marginBottom:24}}>
      <SUICheckbox checked={remind} disabled={paid} onChange={event=>setRemind(event.target.checked)}/>Nhắc tôi vào tháng sau
    </label>
    <SUIButton onClick={()=>pay(!paid)}>{paid?'Thử lại':'Thanh toán thử'}</SUIButton>
    {sheet && <SUIBottomSheetList title="Chọn thuê bao" items={accounts.map(({title},i)=>({id:String(i),title}))}
      onClose={()=>setSheet(false)} onSelect={id=>{select(Number(id));setSheet(false)}}/>}
  </main>
}
`;

const nativeStarter = `import SwiftUI

@main
struct ProtoSandboxApp: App {
    var body: some Scene { WindowGroup { PaymentScreen() } }
}

struct PaymentScreen: View {
    private let accounts = [${accounts.map((a) => '(title: "' + a.title + '", amount: "' + a.amount + '")').join(', ')}]
    @State private var selected = 0
    @State private var sheet = false
    @State private var bank = false
    @State private var remind = false
    @State private var paid = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SUISpacing.x24.value) {
                Text("Internet gia đình").suiFont(.bold, size: .md)
                Text(paid ? "Đã thanh toán thử" : "Thanh toán cước").suiFont(.bold, size: .xl2)
                SUIButton(title: accounts[selected].title, style: .defaultSecondary, size: .medium) { sheet = true }
                    .disabled(paid)
                VStack(alignment: .leading, spacing: SUISpacing.x8.value) {
                    Text("Cước tháng 12")
                    Text(accounts[selected].amount).suiFont(.bold, size: .xl4)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(SUISpacing.x20.value)
                .background(SUIColor.Background.brand_light.color, in: RoundedRectangle(cornerRadius: SUIRadius.x16.value))
                VStack(spacing: SUISpacing.x12.value) {
                    SUIRadioOption(title: "Ví VNPT Money", isSelected: Binding(get: { !bank }, set: { _ in bank = false }), side: .left, isDisabled: paid)
                    SUIRadioOption(title: "Thẻ ngân hàng", isSelected: Binding(get: { bank }, set: { _ in bank = true }), side: .left, isDisabled: paid)
                    SUICheckbox(title: "Nhắc tôi vào tháng sau", isSelected: $remind, side: .left, isDisabled: paid)
                }
                SUIButton(title: paid ? "Thử lại" : "Thanh toán thử") { paid.toggle() }
            }
            .foregroundColor(SUIColor.Content.neutral_strong.color)
            .padding(SUISpacing.x20.value)
        }
        .sheet(isPresented: $sheet) {
            SUIBottomSheetList(title: "Chọn thuê bao", items: accounts.map { SUIBottomSheetListItem(title: $0.title) },
                onClose: { sheet = false }, onSelect: { item in
                    selected = accounts.firstIndex { $0.title == item.title } ?? selected
                    sheet = false
                }).presentationDetents([.medium])
        }
    }
}
`;

// Xcode 16 synchronized groups include Swift files and the original asset catalog.
// No shell phases, package plugins, signing identities or source-project settings.
const project = `// !$*UTF8*$!
{
 archiveVersion = 1;
 classes = {};
 objectVersion = 77;
 objects = {
  A00000000000000000000001 = { isa = PBXProject; buildConfigurationList = A00000000000000000000002; compatibilityVersion = "Xcode 16.0"; developmentRegion = en; knownRegions = (en, Base, vi); mainGroup = A00000000000000000000003; productRefGroup = A00000000000000000000004; projectDirPath = ""; projectRoot = ""; targets = (A00000000000000000000005); };
  A00000000000000000000002 = { isa = XCConfigurationList; buildConfigurations = (A00000000000000000000006); defaultConfigurationName = Debug; };
  A00000000000000000000003 = { isa = PBXGroup; children = (A00000000000000000000007, A00000000000000000000004); sourceTree = "<group>"; };
  A00000000000000000000004 = { isa = PBXGroup; children = (A00000000000000000000008); name = Products; sourceTree = "<group>"; };
  A00000000000000000000005 = { isa = PBXNativeTarget; buildConfigurationList = A00000000000000000000009; buildPhases = (A0000000000000000000000A,A0000000000000000000000B,A0000000000000000000000C); buildRules = (); dependencies = (); fileSystemSynchronizedGroups = (A00000000000000000000007); name = ProtoSandbox; productName = ProtoSandbox; productReference = A00000000000000000000008; productType = "com.apple.product-type.application"; };
  A00000000000000000000006 = { isa = XCBuildConfiguration; buildSettings = { SDKROOT = iphoneos; IPHONEOS_DEPLOYMENT_TARGET = 17.0; SWIFT_VERSION = 5.0; SWIFT_OPTIMIZATION_LEVEL = "-Onone"; }; name = Debug; };
  A00000000000000000000007 = { isa = PBXFileSystemSynchronizedRootGroup; path = App; sourceTree = "<group>"; };
  A00000000000000000000008 = { isa = PBXFileReference; explicitFileType = wrapper.application; path = ProtoSandbox.app; sourceTree = BUILT_PRODUCTS_DIR; };
  A00000000000000000000009 = { isa = XCConfigurationList; buildConfigurations = (A0000000000000000000000D); defaultConfigurationName = Debug; };
  A0000000000000000000000A = { isa = PBXSourcesBuildPhase; buildActionMask = 2147483647; files = (); runOnlyForDeploymentPostprocessing = 0; };
  A0000000000000000000000B = { isa = PBXFrameworksBuildPhase; buildActionMask = 2147483647; files = (); runOnlyForDeploymentPostprocessing = 0; };
  A0000000000000000000000C = { isa = PBXResourcesBuildPhase; buildActionMask = 2147483647; files = (); runOnlyForDeploymentPostprocessing = 0; };
  A0000000000000000000000D = { isa = XCBuildConfiguration; buildSettings = { PRODUCT_BUNDLE_IDENTIFIER = local.proto.vnpt.sandbox; PRODUCT_NAME = ProtoSandbox; TARGETED_DEVICE_FAMILY = 1; SUPPORTED_PLATFORMS = iphonesimulator; GENERATE_INFOPLIST_FILE = YES; INFOPLIST_KEY_UILaunchScreen_Generation = YES; INFOPLIST_KEY_UIApplicationSceneManifest_Generation = YES; CURRENT_PROJECT_VERSION = 1; MARKETING_VERSION = 1.0; }; name = Debug; };
 };
 rootObject = A00000000000000000000001;
}
`;

export async function writeNativeSandbox(dir: string, files: SourceFileEntry[], scan: SwiftScan, commit?: string) {
  if (!supportsVnpt(scan)) return [];
  const prefix = 'Sources/DesignSystem/';
  const sources = files.filter(
    (file) =>
      file.relPath.startsWith(prefix) &&
      /^(?:(?:Components|Core)\/[\w-]+\.swift|Resources\/Assets\.xcassets\/.+\.(?:json|png|pdf|svg|jpe?g))$/i.test(
        file.relPath.slice(prefix.length),
      ),
  );
  if (!sources.some((f) => f.relPath === prefix + 'Core/SUIEnvironment.swift')) return [];
  if (sources.reduce((n, f) => n + f.size, 0) > 64 * 1024 * 1024) throw new Error('SwiftUI sandbox exceeds 64 MB');
  const written: string[] = [];
  for (const file of sources) {
    const dest = 'Native/App/' + file.relPath.slice(prefix.length);
    await mkdir(path.dirname(path.join(dir, dest)), { recursive: true });
    await copyFile(file.absPath, path.join(dir, dest));
    written.push(dest);
  }
  const generated = {
    'Native/App/ProtoSandboxApp.swift': nativeStarter,
    'Native/ProtoSandbox.xcodeproj/project.pbxproj': project,
    'Native/README.md':
      '# My VNPT sandbox\n\nOpen ProtoSandbox.xcodeproj in Xcode 16 or later. Select an iPhone simulator with iOS 17 or later, then Run. The sample uses local data only. Edit App/ProtoSandboxApp.swift to change the flow.\n\nSource revision ' +
      (commit ?? 'local snapshot') +
      '\n',
  };
  for (const [dest, body] of Object.entries(generated)) {
    await mkdir(path.dirname(path.join(dir, dest)), { recursive: true });
    await writeFile(path.join(dir, dest), body);
    written.push(dest);
  }
  return written;
}

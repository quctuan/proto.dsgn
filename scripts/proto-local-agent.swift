import AppKit
import WebKit

final class LocalAgent: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private let origin = "http://127.0.0.1:29576"
    private let providers = ["codex", "claude", "antigravity"]
    private var provider: String?
    private var window: NSWindow?
    private let webView = WKWebView()

    func applicationWillFinishLaunching(_ notification: Notification) {
        guard let filename = Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String,
              let url = Bundle.main.url(forResource: filename, withExtension: nil),
              let icon = NSImage(contentsOf: url)
        else { return }
        NSApp.applicationIconImage = icon
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 960, height: 680),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Proto Local Agent"
        window.minSize = NSSize(width: 440, height: 460)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.configuration.userContentController.add(self, name: "openSubscriptionSignIn")
        window.contentView = webView
        window.center()
        self.window = window
        openSetup()
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.last,
              url.scheme == "proto-local-agent", url.host == "open",
              url.query == nil, url.fragment == nil, url.user == nil, url.password == nil, url.port == nil,
              url.pathComponents.count == 2, let id = url.pathComponents.last, providers.contains(id)
        else { return }
        provider = id
        if window != nil { openSetup() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ application: NSApplication) -> Bool { true }

    private func openSetup() {
        guard var location = URLComponents(string: origin + "/") else { return }
        if let provider {
            location.queryItems = [URLQueryItem(name: "signin", value: "1"), URLQueryItem(name: "agent", value: provider)]
        }
        if let url = location.url { webView.load(URLRequest(url: url)) }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func isLocal(_ url: URL) -> Bool {
        url.scheme == "http" && url.host == "127.0.0.1" && url.port == 29576
    }

    private func openProvider(_ url: URL) {
        let hosts = ["auth.openai.com", "claude.ai", "claude.com", "console.anthropic.com",
                     "platform.claude.com", "antigravity.google", "nodejs.org", "proto-dsgn-cloud.vercel.app"]
        if url.scheme == "https", let host = url.host, hosts.contains(host), url.user == nil, url.password == nil {
            NSWorkspace.shared.open(url)
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let source = message.frameInfo.request.url, isLocal(source),
              ["/", "/workbench-demo/", "/workbench-demo"].contains(source.path),
              let raw = message.body as? String, let url = URL(string: raw)
        else { return }
        openProvider(url)
    }

    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if isLocal(url) || (action.targetFrame?.isMainFrame == false && url.scheme == "about") {
            decisionHandler(.allow)
        } else {
            if action.navigationType == .linkActivated { openProvider(url) }
            decisionHandler(.cancel)
        }
    }

    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = action.request.url, action.navigationType == .linkActivated { openProvider(url) }
        return nil
    }

    func webView(
        _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
    ) {
        guard frame.isMainFrame, let source = frame.request.url, isLocal(source),
              let window = webView.window else {
            completionHandler(nil)
            return
        }

        let panel = NSOpenPanel()
        panel.canChooseFiles = !parameters.allowsDirectories
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        let alert = NSAlert()
        alert.messageText = "Proto Local Agent could not open"
        alert.informativeText = "Run the Proto Local Agent setup again to restart the local service."
        alert.addButton(withTitle: "Retry")
        alert.addButton(withTitle: "Quit")
        if alert.runModal() == .alertFirstButtonReturn { openSetup() } else { NSApp.terminate(nil) }
    }
}

let application = NSApplication.shared
let agent = LocalAgent()
application.delegate = agent
application.setActivationPolicy(.regular)
application.run()

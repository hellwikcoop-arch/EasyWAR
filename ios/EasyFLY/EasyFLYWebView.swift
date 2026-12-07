// Обгортка WKWebView для EasyFLY.html: офлайн, без мережі, з діалогами JS, вибором файлу
// (<input type="file"> працює в WKWebView сам) і збереженням копії через меню «Поділитися».
import SwiftUI
import UIKit
import WebKit

struct EasyFLYWebView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // Постійне сховище застосунку: IndexedDB/localStorage переживають перезапуск.
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.dataDetectorTypes = []
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsLinkPreview = false
        webView.allowsBackForwardNavigationGestures = false
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.078, green: 0.078, blue: 0.078, alpha: 1) // #141414, як фон сторінки
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        context.coordinator.webView = webView

        // Спершу ставимо правило «жодної мережі», потім відкриваємо сторінку.
        WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "easyfly-offline",
            encodedContentRuleList: Coordinator.blockNetworkRules
        ) { [coordinator = context.coordinator] list, _ in
            Task { @MainActor in
                if let list { webView.configuration.userContentController.add(list) }
                coordinator.loadPage()
            }
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        static let blockNetworkRules = """
        [{"trigger":{"url-filter":"^(https?|wss?|ftp)://"},"action":{"type":"block"}}]
        """

        weak var webView: WKWebView?
        private var downloadTargets: [ObjectIdentifier: URL] = [:]

        func loadPage() {
            guard let webView else { return }
            guard let page = Bundle.main.url(forResource: "EasyFLY", withExtension: "html") else {
                webView.loadHTMLString(
                    "<meta name=viewport content='width=device-width'><body style='font:17px -apple-system;color:#eee;background:#141414;padding:24px'>"
                        + "<h2>EasyFLY</h2><p>У збірці немає файлу EasyFLY.html. Виконайте <code>npm run build:easyfly-ios</code> і зберіть застосунок знову.</p>",
                    baseURL: nil)
                return
            }
            webView.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        }

        // MARK: Навігація: лише сам файл, blob:, data:, about:. Зовнішні адреси не відкриваються.

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if action.shouldPerformDownload { decisionHandler(.download); return }
            let scheme = action.request.url?.scheme?.lowercased() ?? ""
            decisionHandler(["file", "blob", "data", "about"].contains(scheme) ? .allow : .cancel)
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            decisionHandler(response.canShowMIMEType ? .allow : .download)
        }

        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
            download.delegate = self
        }

        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
            download.delegate = self
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            // Система вивантажила сторінку з пам'яті: відкриваємо знову (дані в сховищі, замок попросить фразу).
            loadPage()
        }

        // MARK: Збереження копії (.easyfly): тимчасовий файл → меню «Поділитися» → «Зберегти у Файли».

        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                      suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("easyfly-export", isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let safeName = suggestedFilename.isEmpty ? "EasyFLY.easyfly" : suggestedFilename
            let target = dir.appendingPathComponent(safeName)
            try? FileManager.default.removeItem(at: target)
            downloadTargets[ObjectIdentifier(download)] = target
            completionHandler(target)
        }

        func downloadDidFinish(_ download: WKDownload) {
            guard let url = downloadTargets.removeValue(forKey: ObjectIdentifier(download)) else { return }
            presentShareSheet(for: url)
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            downloadTargets.removeValue(forKey: ObjectIdentifier(download))
            presentAlert(message: "Не вдалося зберегти файл: \(error.localizedDescription)") {}
        }

        private func presentShareSheet(for url: URL) {
            guard let presenter = topViewController(), let webView else { return }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = webView
            sheet.popoverPresentationController?.sourceRect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
            sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: url) }
            presenter.present(sheet, animated: true)
        }

        // MARK: Діалоги JavaScript (alert / confirm / prompt) українською.

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            presentAlert(message: message, completion: completionHandler)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            guard let presenter = topViewController() else { completionHandler(false); return }
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Скасувати", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "Так", style: .default) { _ in completionHandler(true) })
            presenter.present(alert, animated: true)
        }

        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                     defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                     completionHandler: @escaping (String?) -> Void) {
            guard let presenter = topViewController() else { completionHandler(nil); return }
            let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            alert.addTextField { $0.text = defaultText }
            alert.addAction(UIAlertAction(title: "Скасувати", style: .cancel) { _ in completionHandler(nil) })
            alert.addAction(UIAlertAction(title: "Гаразд", style: .default) { _ in
                completionHandler(alert.textFields?.first?.text)
            })
            presenter.present(alert, animated: true)
        }

        // Посилання target=_blank не відкривають нових вікон і не виходять у мережу.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url, ["blob", "data"].contains(url.scheme?.lowercased() ?? "") {
                webView.load(action.request)
            }
            return nil
        }

        private func presentAlert(message: String, completion: @escaping () -> Void) {
            guard let presenter = topViewController() else { completion(); return }
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Гаразд", style: .default) { _ in completion() })
            presenter.present(alert, animated: true)
        }

        private func topViewController() -> UIViewController? {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            var top = scenes.flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController
            while let next = top?.presentedViewController { top = next }
            return top
        }
    }
}

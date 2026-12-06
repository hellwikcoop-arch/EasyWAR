// EasyFLY для iPhone: нативна оболонка SwiftUI + WKWebView навколо офлайн-збірки EasyFLY.html
// (npm run build:easyfly-ios → ios/EasyFLY/Web/EasyFLY.html). Мережі немає: усі http(s)-запити
// блокуються правилом WKContentRuleList, переходи дозволені лише всередині файлу.
// Дані — зашифроване сховище сторінки (IndexedDB/localStorage WKWebView у пісочниці застосунку).
import SwiftUI

@main
struct EasyFLYApp: App {
    var body: some Scene {
        WindowGroup {
            EasyFLYWebView()
                .ignoresSafeArea() // сторінка сама враховує виріз і індикатор (viewport-fit=cover + safe-area-inset)
                .background(Color(red: 0.078, green: 0.078, blue: 0.078).ignoresSafeArea())
                .preferredColorScheme(.dark)
        }
    }
}

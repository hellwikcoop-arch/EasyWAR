// Розпізнає текст на скриншоті симулятора (Vision, офлайн) і друкує рядки. Лише для CI.
// Запуск: swift ios/ci/ocr.swift <файл.png>
import Foundation
import Vision
import AppKit

let path = CommandLine.arguments[1]
guard let image = NSImage(contentsOfFile: path),
      let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    FileHandle.standardError.write("не вдалося прочитати \(path)\n".data(using: .utf8)!)
    exit(2)
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
let supported = (try? request.supportedRecognitionLanguages()) ?? []
request.recognitionLanguages = ["uk-UA", "en-US"].filter { supported.contains($0) }
try VNImageRequestHandler(cgImage: cg).perform([request])
for observation in request.results ?? [] {
    if let line = observation.topCandidates(1).first?.string { print(line) }
}

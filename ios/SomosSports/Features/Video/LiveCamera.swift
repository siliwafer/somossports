import SwiftUI
import WebKit
import AVFoundation

/// The phone camera, published to the stream server over WebRTC (WHIP), the
/// same way the web app does it. Runs in a web view so the app needs no
/// streaming library. Shows the camera preview while it sends.
struct LiveCameraView: UIViewRepresentable {
    let whipUrl: String
    var onStatus: (String) -> Void = { _ in }

    func makeCoordinator() -> Coordinator { Coordinator(onStatus: onStatus) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(context.coordinator, name: "status")
        let web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.isScrollEnabled = false
        web.loadHTMLString(Self.page(whipUrl), baseURL: URL(string: "https://camera.somossports.com/"))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.evaluateJavaScript("window.stopLive && window.stopLive()")
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "status")
    }

    final class Coordinator: NSObject, WKUIDelegate, WKScriptMessageHandler {
        let onStatus: (String) -> Void
        init(onStatus: @escaping (String) -> Void) { self.onStatus = onStatus }

        // The page asks for the camera: the app already has permission from the system prompt.
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
            decisionHandler(.grant)
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if let s = message.body as? String { onStatus(s) }
        }
    }

    static func page(_ whip: String) -> String {
        let url = whip.replacingOccurrences(of: "\\", with: "").replacingOccurrences(of: "'", with: "")
        return """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html,body{margin:0;height:100%;background:#000}video{width:100%;height:100%;object-fit:cover}</style></head>
        <body><video id="v" autoplay muted playsinline></video><script>
        const say = (s) => window.webkit.messageHandlers.status.postMessage(s);
        let pc, cam;
        window.stopLive = () => { pc && pc.close(); cam && cam.getTracks().forEach(t => t.stop()); };
        (async () => {
          try {
            cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: 1280, height: 720 }, audio: true });
            document.getElementById('v').srcObject = cam;
            pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
            cam.getTracks().forEach(t => pc.addTransceiver(t, { direction: 'sendonly' }));
            await pc.setLocalDescription(await pc.createOffer());
            await new Promise(r => { if (pc.iceGatheringState === 'complete') r(); pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && r(); setTimeout(r, 3000); });
            const res = await fetch('\(url)', { method: 'POST', headers: { 'content-type': 'application/sdp' }, body: pc.localDescription.sdp });
            if (!res.ok) throw new Error('The stream server said ' + res.status);
            await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
            pc.onconnectionstatechange = () => say(pc.connectionState);
            say('sending');
          } catch (e) { say('error: ' + e.message); }
        })();
        </script></body></html>
        """
    }
}

/// Ask for camera and microphone before going live.
enum CapturePermission {
    static func request() async -> Bool {
        let video = await AVCaptureDevice.requestAccess(for: .video)
        let audio = await AVCaptureDevice.requestAccess(for: .audio)
        return video && audio
    }
}

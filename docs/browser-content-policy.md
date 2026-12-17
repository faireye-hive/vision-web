# Browser content policy

The production Vite build puts an enforcing Content Security Policy in the document head, before application scripts. The generated `404.html` copies that policy for hosts that use it to serve SPA deep links. The Vite development server keeps the existing image and embed rules but omits the production script rules so its React refresh preamble can load.

| Directive | Policy |
| --- | --- |
| `script-src` and `script-src-attr` | Production JavaScript comes from the app's origin. Inline scripts and event-handler attributes, off-origin scripts, and implicit JavaScript evaluation are not allowed. |
| `worker-src` | Workers must start from the app's origin. The speech worker is part of the bundle. Its own pinned runtime module imports and WebAssembly execute in the separate, HTTP-served worker, not the document. Do not copy this document policy onto all asset responses without designing and testing a worker policy separately. |
| `frame-src` | YouTube's privacy-enhanced embed origin and BitChute's embed origin only. 3Speak uses an HLS video element, not an iframe. |
| `img-src`, `object-src`, `base-uri` | Existing restrictions stay in place: remote images use the approved proxy, plugin objects are disabled, and posts cannot redefine the base URL. |

## Wallet compatibility

Hive Keychain's isolated content script may run even when the document blocks the extension JavaScript it tries to insert. The app prefers the native provider when available. Otherwise its same-origin adapter discovers the extension through the existing public DOM event protocol, then forwards only operations the app already exposes. It matches responses to pending requests and does not sign, grant permissions, resend transactions, or allow all browser-extension origins.

References: [Hive Keychain's public page bridge](https://github.com/hive-keychain/hive-keychain-extension/blob/ff700b9/public/hive_keychain.js) and [extension-side integration](https://github.com/hive-keychain/hive-keychain-extension/blob/ff700b9/src/content-scripts/hive/web-interface/index.ts).

## Verification and limits

Run `npm test`, `npm run lint`, `npm run build`, then the Chromium fixture in `scripts/smoke/content-security-policy.mjs`. The fixture uses local mock wallet responses and video/model responses; no keys, remote player sessions or blockchain operations are involved. Verify with installed Keychain and the actual media runtimes on a staging deployment before rollout.

This policy is a second layer alongside markup sanitization, URL checks and image proxying. It is not a guarantee against every XSS issue and does not restrict configurable Hive RPC connections. A static HTML meta policy does not support `frame-ancestors` or report-only mode. If using additional production response headers, [Render documents how to configure them](https://render.com/docs/static-site-headers); browsers enforce the combined policies.

import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const dest = path.resolve(import.meta.dirname, 'app', 'src', 'main', 'assets', 'www')
fs.mkdirSync(dest, { recursive: true })

const files = [
  'book.js',
  'html-parser.js',
  'source.js',
  'studio.js',
  'studio.css',
  'terms.js',
  'terms-worker.js',
  'highlight.js',
  'find.js',
  'find-worker.js',
  'sentence-pictures.js',
  'cover-studio.js',
  'cover-studio.css',
]

for (const name of files) {
  let content = fs.readFileSync(path.join(root, name), 'utf8')
  if (name === 'studio.js') {
    // Allow Android WebView HTTPS asset interception for both main view and preview iframe (CRLF-safe)
    const replacedUrl = content.replace(
      /const imageURL = \(p, size = 'thumb'\) =>\r?\n\s*'moye:\/\/' \+ size \+ '\/asset\?path=' \+ encodeURIComponent\(p\)/,
      "const imageURL = (p, size = 'thumb') =>\n  window.__MOYE_ANDROID_IMAGE_URL__\n    ? window.__MOYE_ANDROID_IMAGE_URL__(p, size)\n    : 'moye://' + size + '/asset?path=' + encodeURIComponent(p)",
    )
    if (replacedUrl === content) throw new Error('Failed to patch imageURL in studio.js')
    const replacedCsp = replacedUrl.replace(
      "img-src moye:; style-src &apos;unsafe-inline&apos;",
      "img-src moye: https://appassets.androidplatform.net data:; font-src https://appassets.androidplatform.net data:; style-src &apos;unsafe-inline&apos;",
    )
    if (replacedCsp === replacedUrl) throw new Error('Failed to patch preview CSP (font-src/img-src) in studio.js')
    content = replacedCsp
  }
  fs.writeFileSync(path.join(dest, name), content, 'utf8')
}

// Generate Android-adapted index.html with mobile viewport, bridge, and mobile CSS/JS
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
html = html.replace(
  '<meta charset="utf-8" />',
  '<meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" />',
)
html = html.replace(
  "img-src moye: data: blob:;",
  "img-src moye: https://appassets.androidplatform.net data: blob:;",
)
html = html.replace(
  '<link rel="stylesheet" href="cover-studio.css" />',
  '<link rel="stylesheet" href="cover-studio.css" />\n    <link rel="stylesheet" href="mobile-android.css" />',
)
html = html.replace(
  '<script src="book.js"></script>',
  '<script src="book.js"></script>\n    <script src="android-bridge.js"></script>',
)
html = html.replace(
  '<script src="cover-studio.js"></script>',
  '<script src="cover-studio.js"></script>\n    <script src="mobile-android.js"></script>',
)
fs.writeFileSync(path.join(dest, 'index.html'), html, 'utf8')

console.log('Synced', files.length + 1, 'web core files into', dest)

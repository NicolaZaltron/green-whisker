// Metro config: lets the web build load the SQLite WebAssembly file (expo-sqlite on web)
// and sends the headers that SharedArrayBuffer needs in the browser.
const fs = require('node:fs');
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push('wasm');

// The rebrand icon component is deliberately local and ignored by Git. Resolve its import to
// the stock icon fallback when assets/rebrand is absent from a standard repository checkout.
const rebrandIcon = path.join(__dirname, 'assets/rebrand/ui_icons/BrandIcon.tsx');
const fallbackIcon = path.join(__dirname, 'src/components/ui/BrandIconFallback.tsx');
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@rebrand/BrandIcon') {
    const target = fs.existsSync(rebrandIcon) ? rebrandIcon : fallbackIcon;
    return context.resolveRequest(context, target, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

config.server.enhanceMiddleware = middleware => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  return middleware(req, res, next);
};

module.exports = config;

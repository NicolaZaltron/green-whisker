const fs = require('node:fs');
const path = require('node:path');

const REBRAND_DIR = path.join(__dirname, 'assets', 'rebrand');
const REBRAND_MANIFEST = path.join(REBRAND_DIR, 'brand.json');

const REBRAND_ASSETS = {
  icon: 'app_icon/icon_1024_opaque.png',
  androidForeground: 'android/launcher/ic_launcher_foreground.png',
  androidMonochrome: 'android/launcher/ic_launcher_monochrome.png',
  androidBackground: 'android/launcher/ic_launcher_background.png',
  splash: 'splash/splash_icon_1024.png',
  notification: 'android/notification/ic_notification_onion_96.png',
  favicon: 'web/favicon-48x48.png',
};

function rebrandAsset(relativePath) {
  return `./assets/rebrand/${relativePath}`;
}

function getRebrand() {
  if (!fs.existsSync(REBRAND_DIR)) return null;
  if (!fs.statSync(REBRAND_DIR).isDirectory()) {
    throw new Error('assets/rebrand deve essere una cartella.');
  }
  if (!fs.existsSync(REBRAND_MANIFEST)) {
    throw new Error('La cartella assets/rebrand attiva il profilo alternativo e richiede brand.json.');
  }

  const brand = JSON.parse(fs.readFileSync(REBRAND_MANIFEST, 'utf8'));
  if (typeof brand.name !== 'string' || !brand.name.trim()) {
    throw new Error('assets/rebrand/brand.json deve contenere un campo "name" non vuoto.');
  }
  if (typeof brand.splashBackgroundColor !== 'string' || !brand.splashBackgroundColor.trim()) {
    throw new Error('assets/rebrand/brand.json deve contenere "splashBackgroundColor".');
  }
  if (typeof brand.notificationColor !== 'string' || !brand.notificationColor.trim()) {
    throw new Error('assets/rebrand/brand.json deve contenere "notificationColor".');
  }

  const missingAssets = Object.values(REBRAND_ASSETS)
    .filter(relativePath => relativePath !== REBRAND_ASSETS.androidBackground)
    .filter(relativePath => !fs.existsSync(path.join(REBRAND_DIR, relativePath)));
  if (missingAssets.length > 0) {
    throw new Error(`Profilo rebrand incompleto; mancano: ${missingAssets.join(', ')}.`);
  }

  const hasAdaptiveBackground = fs.existsSync(path.join(REBRAND_DIR, REBRAND_ASSETS.androidBackground));
  if (!hasAdaptiveBackground && typeof brand.androidAdaptiveIconBackgroundColor !== 'string') {
    throw new Error('Aggiungere android/launcher/ic_launcher_background.png oppure "androidAdaptiveIconBackgroundColor" in brand.json.');
  }

  return brand;
}

function overridePluginOptions(plugins, pluginName, overrides) {
  return plugins.map(plugin => {
    if (!Array.isArray(plugin) || plugin[0] !== pluginName) return plugin;
    return [plugin[0], { ...(plugin[1] || {}), ...overrides }, ...plugin.slice(2)];
  });
}

module.exports = ({ config }) => {
  const brand = getRebrand();
  if (!brand) return config;

  const icon = rebrandAsset(REBRAND_ASSETS.icon);
  const adaptiveBackgroundImage = fs.existsSync(path.join(REBRAND_DIR, REBRAND_ASSETS.androidBackground))
    ? rebrandAsset(REBRAND_ASSETS.androidBackground)
    : null;
  const androidAdaptiveIcon = {
    ...(config.android?.adaptiveIcon || {}),
    foregroundImage: rebrandAsset(REBRAND_ASSETS.androidForeground),
    monochromeImage: rebrandAsset(REBRAND_ASSETS.androidMonochrome),
  };
  if (adaptiveBackgroundImage) {
    androidAdaptiveIcon.backgroundImage = adaptiveBackgroundImage;
    delete androidAdaptiveIcon.backgroundColor;
  } else {
    androidAdaptiveIcon.backgroundColor = brand.androidAdaptiveIconBackgroundColor;
    delete androidAdaptiveIcon.backgroundImage;
  }

  const plugins = overridePluginOptions(config.plugins || [], 'expo-splash-screen', {
    image: rebrandAsset(REBRAND_ASSETS.splash),
    backgroundColor: brand.splashBackgroundColor,
  });
  const updatedPlugins = overridePluginOptions(plugins, 'expo-notifications', {
    icon: rebrandAsset(REBRAND_ASSETS.notification),
    color: brand.notificationColor,
  });
  const ios = config.ios?.icon
    ? { ...config.ios, icon }
    : config.ios;

  return {
    ...config,
    name: brand.name.trim(),
    icon,
    ios,
    android: {
      ...config.android,
      adaptiveIcon: androidAdaptiveIcon,
    },
    web: {
      ...config.web,
      favicon: rebrandAsset(REBRAND_ASSETS.favicon),
    },
    plugins: updatedPlugins,
  };
};

const fs = require('node:fs');
const path = require('node:path');

const REBRAND_DIR = path.join(__dirname, 'assets', 'rebrand');
const REBRAND_MANIFEST = path.join(REBRAND_DIR, 'brand.json');
const REBRAND_UI_ICON = 'ui_icons/BrandIcon.tsx';

const REBRAND_ASSETS = {
  icon: 'app_icon/icon_1024_opaque.png',
  androidForeground: 'android/launcher/ic_launcher_foreground.png',
  androidMonochrome: 'android/launcher/ic_launcher_monochrome.png',
  androidBackground: 'android/launcher/ic_launcher_background.png',
  splash: 'splash/splash_icon_1024.png',
  androidSplash: 'splash/splash_lockup_1024.png',
  notification: 'android/notification/ic_notification_onion_96.png',
  favicon: 'web/favicon-48x48.png',
};

const THEME_COLOR_KEYS = [
  'background', 'surface', 'surfaceAlt', 'surfaceMuted', 'border', 'borderStrong',
  'text', 'textSecondary', 'textMuted', 'primary', 'onPrimary', 'primarySoft', 'primaryText',
  'danger', 'dangerSoft', 'overlay', 'shadow', 'accent', 'accentSoft',
  'warningText', 'warningSoft', 'infoSoft', 'infoBorder', 'successSoft', 'successBorder',
  'neutralStrong', 'neutralText', 'neutralIcon', 'surfaceAltGlass',
  'cautionText', 'cautionSoft', 'controlTrack',
];

const SHOPPING_DEPARTMENTS = [
  'CAT_SHOPPING_VERDURA', 'CAT_SHOPPING_BANCO_FRIGO', 'CAT_SHOPPING_PANE_E_PRODOTTI_DA_FORNO',
  'CAT_SHOPPING_PASTA_E_CEREALI', 'CAT_SHOPPING_LEGUMI', 'CAT_SHOPPING_BEVANDE_VEGETALI',
  'CAT_SHOPPING_FARINE', 'CAT_SHOPPING_CONSERVE', 'CAT_SHOPPING_CONDIMENTI',
  'CAT_SHOPPING_SPEZIE_ED_ERBE_AROMATICHE', 'CAT_SHOPPING_FRUTTA_SECCA_E_SEMI_OLEOSI',
  'CAT_SHOPPING_DOLCIFICANTI', 'CAT_SHOPPING_CASA_PULIZIA', 'CAT_SHOPPING_IGIENE_PERSONA',
  'CAT_SHOPPING_CUCINA_ACCESSORI', 'CAT_SHOPPING_ANIMALI', 'CAT_SHOPPING_VARIE',
];

function isThemeColor(value) {
  return typeof value === 'string' && (
    /^#[0-9a-f]{3,8}$/i.test(value)
    || /^rgba?\(\s*[\d.]+%?(?:\s*,\s*[\d.]+%?){2}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(value)
  );
}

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
  if (brand.notificationBrandName !== undefined && (typeof brand.notificationBrandName !== 'string' || !brand.notificationBrandName.trim())) {
    throw new Error('assets/rebrand/brand.json: "notificationBrandName" deve essere una stringa non vuota.');
  }

  if (brand.themeColors !== undefined) {
    if (!brand.themeColors || typeof brand.themeColors !== 'object' || Array.isArray(brand.themeColors)) {
      throw new Error('assets/rebrand/brand.json: "themeColors" deve essere un oggetto.');
    }
    for (const mode of ['light', 'dark']) {
      const theme = brand.themeColors[mode];
      if (theme === undefined) continue;
      if (!theme || typeof theme !== 'object' || Array.isArray(theme)) {
        throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}" deve essere un oggetto.`);
      }
      const allowedThemeKeys = new Set([...THEME_COLOR_KEYS, 'primaryButton', 'departments']);
      for (const key of Object.keys(theme)) {
        if (!allowedThemeKeys.has(key)) {
          throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}.${key}" non è un ruolo colore supportato.`);
        }
      }
      const primaryButton = theme.primaryButton;
      if (primaryButton !== undefined && (!primaryButton || typeof primaryButton !== 'object' || Array.isArray(primaryButton))) {
        throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}.primaryButton" deve essere un oggetto.`);
      }
      for (const key of THEME_COLOR_KEYS) {
        const color = theme[key];
        if (color !== undefined && !isThemeColor(color)) {
          throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}.${key}" deve essere un colore esadecimale o rgba().`);
        }
      }
      for (const key of ['background', 'foreground']) {
        const color = primaryButton?.[key];
        if (color !== undefined && !isThemeColor(color)) {
          throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}.primaryButton.${key}" deve essere un colore esadecimale o rgba().`);
        }
      }
      const departments = theme.departments;
      if (departments !== undefined && (!departments || typeof departments !== 'object' || Array.isArray(departments))) {
        throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}.departments" deve essere un oggetto.`);
      }
      for (const [department, colors] of Object.entries(departments || {})) {
        if (department !== 'fallback' && !SHOPPING_DEPARTMENTS.includes(department)) {
          throw new Error(`assets/rebrand/brand.json: reparto sconosciuto "${department}" in themeColors.${mode}.departments.`);
        }
        if (!colors || typeof colors !== 'object' || Array.isArray(colors)) {
          throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}.departments.${department}" deve essere un oggetto.`);
        }
        for (const [key, color] of Object.entries(colors)) {
          if (!['bg', 'text', 'border'].includes(key) || !isThemeColor(color)) {
            throw new Error(`assets/rebrand/brand.json: "themeColors.${mode}.departments.${department}.${key}" deve specificare bg, text o border con un colore esadecimale o rgba().`);
          }
        }
      }
    }
  }

  const missingAssets = Object.values(REBRAND_ASSETS)
    .filter(relativePath => relativePath !== REBRAND_ASSETS.androidBackground)
    .filter(relativePath => !fs.existsSync(path.join(REBRAND_DIR, relativePath)));
  if (!fs.existsSync(path.join(REBRAND_DIR, REBRAND_UI_ICON))) missingAssets.push(REBRAND_UI_ICON);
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
    android: {
      image: rebrandAsset(REBRAND_ASSETS.androidSplash),
      imageWidth: 130,
    },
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
    extra: {
      ...(config.extra || {}),
      rebrandEnabled: true,
      brandThemeColors: brand.themeColors || {},
      notificationBrandName: (brand.notificationBrandName || brand.name).trim(),
    },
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

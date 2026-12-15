# Profilo facoltativo di rebranding

`app.json` resta il profilo base: se `assets/rebrand/` non esiste, Expo usa il nome dell'app e i riferimenti agli asset già presenti. Per attivare un rebranding, copiare il relativo pacchetto di asset in `assets/rebrand/`, mantenere la struttura delle sottocartelle e aggiungere `assets/rebrand/brand.json`. Il campo facoltativo `notificationBrandName` imposta il nome del brand mostrato nei titoli delle notifiche; se manca, viene usato `name`.

I colori dell'app hanno valori base in `src/theme/palette.ts`; `brand.json` deve contenere solo gli override necessari. In `themeColors.light` e `themeColors.dark` si può sovrascrivere qualsiasi ruolo della palette, usando valori esadecimali o `rgba()`. I ruoli disponibili sono: `background`, `surface`, `surfaceAlt`, `surfaceMuted`, `border`, `borderStrong`, `text`, `textSecondary`, `textMuted`, `primary`, `onPrimary`, `primarySoft`, `primaryText`, `danger`, `dangerSoft`, `overlay`, `shadow`, `accent`, `accentSoft`, `warningText`, `warningSoft`, `infoSoft`, `infoBorder`, `successSoft`, `successBorder`, `neutralStrong`, `neutralText`, `neutralIcon`, `surfaceAltGlass`, `cautionText`, `cautionSoft` e `controlTrack`.

Anche i colori dei reparti della lista della spesa si possono sovrascrivere selettivamente con `departments`, usando `bg`, `text` e `border`; `fallback` imposta i colori per reparti senza una voce specifica. Ogni chiave non indicata mantiene il valore base. Esempio minimale:

```json
{
  "name": "Example App",
  "splashBackgroundColor": "#FFFFFF",
  "notificationColor": "#000000",
  "themeColors": {
    "light": { "background": "#FFFFFF", "primary": "#222222" },
    "dark": { "background": "#111111", "primary": "#FFFFFF" }
  }
}
```

Il formato precedente `primaryButton.background` e `primaryButton.foreground` resta accettato come alias di `primary` e `onPrimary`.

La cartella attiva deve contenere questi asset:

- `app_icon/icon_1024_opaque.png`
- `android/launcher/ic_launcher_foreground.png`
- `android/launcher/ic_launcher_monochrome.png`
- `splash/splash_icon_1024.png`
- `splash/splash_lockup_1024.png`
- `android/notification/ic_notification_onion_96.png`
- `web/favicon-48x48.png`
- `ui_icons/BrandIcon.tsx`

`android/launcher/ic_launcher_background.png` è incluso nel pack e verrà usato come sfondo adaptive. Se non è presente, specificare `androidAdaptiveIconBackgroundColor` nel manifest.

La splash iOS usa `splash/splash_icon_1024.png`; Android usa `splash/splash_lockup_1024.png`, con il wordmark sotto al simbolo. Un SVG sorgente può essere conservato facoltativamente nel profilo per modifiche grafiche; la build usa gli asset PNG esportati.

`app_icon/icon_1024_opaque.png` deve avere sfondo opaco e mantenere il simbolo centrato entro circa il 60% della larghezza, così resta libero dalla maschera circolare del launcher.

La presenza della cartella attiva il profilo. Se mancano `brand.json`, un asset richiesto o il componente icona, Expo segnala l'elemento mancante invece di creare un profilo misto. Il profilo fornisce nome e asset dell'app; slug, scheme, owner, ID EAS e identificatori Android/iOS restano quelli di `app.json`. Quando il profilo è attivo, `app.config.js` aggiunge `extra.rebrandEnabled`, `extra.brandThemeColors` e `extra.notificationBrandName`; la barra di navigazione usa l'icona del profilo, il tema applica gli override facoltativi per tema chiaro e scuro e le notifiche usano l'etichetta di brand configurata.

Il componente `ui_icons/BrandIcon.tsx` resta in `assets/rebrand/`, esclusa dal repository standard tramite `.gitignore`. Metro risolve l'import opzionale sul componente se la cartella esiste e su un'icona Ionicons standard se manca, così il checkout base continua a compilare. Per icone vettoriali usare path JSX di `react-native-svg` o XML inline: non caricare SVG locali con `fetch()`, perché gli URI degli asset installati non sono URL di rete. Il componente deve disegnare l'icona subito e prevedere un ripiego Ionicons per eventuali errori.

Controllare il risultato con `npx expo config --type public`. Le icone e lo splash aggiornano i binari nelle nuove build native.

# Profilo facoltativo UMAMI

`app.json` rimane il profilo base: se `assets/rebrand/` non esiste, Expo usa esattamente il nome e i riferimenti agli asset attuali. Per attivare UMAMI, copiare il contenuto di `work/UMAMI rebrand/NEW/` direttamente in `assets/rebrand/` mantenendo la struttura delle sottocartelle e aggiungere `assets/rebrand/brand.json`.

Esempio di `brand.json`:

```json
{
  "name": "UMAMI",
  "splashBackgroundColor": "#F8EFF8",
  "notificationColor": "#120D14"
}
```

La cartella attiva deve contenere questi asset:

- `app_icon/icon_1024_opaque.png`
- `android/launcher/ic_launcher_foreground.png`
- `android/launcher/ic_launcher_monochrome.png`
- `splash/splash_icon_1024.png`
- `android/notification/ic_notification_onion_96.png`
- `web/favicon-48x48.png`

`android/launcher/ic_launcher_background.png` è incluso nel pack e verrà usato come sfondo adaptive. Se non è presente, specificare `androidAdaptiveIconBackgroundColor` nel manifest.

La presenza della cartella attiva il profilo: se manca `brand.json` o un asset richiesto, Expo segnala un errore con il dettaglio invece di costruire un profilo misto. Il nome e gli asset vengono dal profilo; slug, scheme, owner, ID EAS e identificatori Android/iOS restano quelli di `app.json`.

Controllare il risultato con `npx expo config --type public`. Le icone e lo splash aggiornano i binari nelle nuove build native.

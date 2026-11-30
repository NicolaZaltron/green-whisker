# Piano: promemoria integratori (notifiche locali)

Stato: da implementare. Piano separato dalla sincronizzazione (`docs/plan-sync-supabase.md`).

## Contesto

Icona campanella in alto a destra nel tab Nutrizione per impostare promemoria: B12 e Omega-3 come preset (dalle Regole d'oro) e qualsiasi promemoria personalizzabile. Esempi: lattasi ogni giorno alle 12 e alle 18, oppure B12 con uno schema diverso da quello proposto. Nel codice ci sono già due `// TODO(notifiche)` in `src/constants/vegplateRules.ts` (righe ~17 e ~20) sulle regole `fats` e `b12`.

Scelte già fatte: solo notifiche **locali** (niente push remote), preset B12 e Omega-3, promemoria personalizzati con nome libero, più orari al giorno e giorni scelti.

## Fatti verificati

- `expo-notifications` **non è installato** e `app.json` non ha configurazione per le notifiche. Il progetto compila già in nativo (`expo run:ios|android`), ma serve una nuova build di sviluppo: Expo Go non basta per icona e colore.
- Docs SDK 58 (https://docs.expo.dev/versions/v58.0.0/sdk/notifications/):
  - installazione con `npx expo install expo-notifications`;
  - trigger `DAILY` (ora, minuti) e `WEEKLY` (weekday 1-7, con 1 = domenica, ora, minuti); la pagina etichetta `WEEKLY` come specifico Android e indica `CALENDAR` per iOS;
  - il canale Android va creato prima del permesso su Android 13+;
  - `setNotificationHandler` obbligatorio per mostrare le notifiche in primo piano.
- **Rischio schema:** `applySchema` (`src/db/schema.ts`) elimina e ricrea *tutte* le tabelle quando si aumenta `SCHEMA_VERSION`. Per i promemoria **non si tocca lo schema**: si usa `kv_store` (`getKV` / `setKV` in `src/db/database.ts`), già incluso nel backup (`readAllKv` in `src/db/backupDb.ts`).

## Modello dati

`Reminder { id, name, presetId?: 'b12' | 'omega3', enabled, times: string[] /* "HH:MM" */, days: number[] /* 1-7 */ }`

Lista salvata come JSON in `kv_store` sotto una chiave dedicata. Nuovo `src/services/remindersService.ts` con load/save e validazione, sul modello di `parseVisibleTabs` in `src/utils/visibleTabs.ts`.

Preset (testi e schemi dalle Regole d'oro, chiavi `nutrition.rules.b12` in `src/i18n/locales/it.json`):
- B12: "due volte a settimana" (es. lun/gio) oppure "ogni giorno";
- Omega-3: "ogni giorno".

Sono solo valori iniziali: nome, orari e giorni restano modificabili.

## Scheduling

- `src/utils/reminderTriggers.ts` (funzione pura, testabile): da un `Reminder` produce l'elenco dei trigger.
  - Se `days` copre tutti i 7 giorni: un `DAILY` per ogni orario.
  - Altrimenti: un trigger per ogni coppia giorno × orario.
  - Calcola anche il numero totale di notifiche pendenti, per un controllo di sicurezza. Il limite iOS di 64 notifiche pendenti viene dalla mia conoscenza e **non è confermato dalla pagina letta**: da verificare.
- `src/services/notificationsService.ts`: strategia **cancella tutto e riprogramma** (`cancelAllScheduledNotificationsAsync`, poi si riprogramma da `kv_store`). È idempotente e non richiede di tenere gli id.
  - Si richiama all'avvio (dopo `initDatabase` in `prepare()` di `src/app/_layout.tsx`), dopo ogni modifica, dopo un restore di backup e al cambio lingua (i testi sono tradotti al momento della programmazione).
- Il permesso si chiede **solo alla prima attivazione** di un promemoria, non all'avvio. Se negato: `InlineNotice` con `Linking.openSettings()`.
- Canale Android `supplements`, creato prima della richiesta di permesso.
- **Da verificare su dispositivo reale:** il comportamento di `WEEKLY` su iOS. In caso, si passa a `CALENDAR` dietro lo stesso wrapper.

## UI (riuso dei componenti esistenti)

- `src/app/(tabs)/nutrition.tsx`: `ScreenHeader actions={<CircleButton icon="notifications-outline" … />}` (oggi senza `actions`). Il pulsante apre la modale.
- Nuovo `src/components/nutrition/RemindersModal.tsx` (`SheetModal fullScreen` + `ModalHeader`): elenco con `ListRow` + `Toggle`, pulsante "Aggiungi", scorciatoie ai preset B12 e Omega-3.
- Editor (nella stessa modale o in un `CenterDialog`):
  - nome con `AppTextField`;
  - giorni con `SegmentedControl multiple`, come nella modale "Pianifica su altri giorni" (`src/components/planner/CopyEntryModal.tsx`);
  - elenco orari con aggiungi e rimuovi;
  - salva ed elimina con `ConfirmDialog`.
- Selezione orario: consigliato `@react-native-community/datetimepicker` (`npx expo install`, va comunque in build nativa). Prima di usarlo: verificare i docs Expo v58 e prevedere un fallback per il web. Alternativa senza dipendenza: due `Select` per ore e minuti.
- Scorciatoia dalle Regole d'oro: nelle card B12 e Omega-3 (`RuleCard` in `src/components/nutrition/RulesTab.tsx`, regole con `supplement: true` in `vegplateRules.ts`) un pulsante "Imposta promemoria" che apre la modale con il preset. A fine lavoro si rimuovono i due `TODO(notifiche)`.
- Opzionale, in coda: il tap su una notifica apre il tab Nutrizione. Piccolo componente con `useLastNotificationResponse` dentro `ThemedNavigation` (`_layout.tsx`) e `router.push`.

## Configurazione e traduzioni

- `app.json`: plugin `expo-notifications` con `color`, `icon` (PNG bianco 96×96 con trasparenza, da creare) e `enableRemoteNotifications: false` (solo notifiche locali, niente entitlement push).
- `src/i18n/locales/it.json` e `en.json`: nuovo gruppo `nutrition.reminders.*` (titolo, preset, giorni, orari, permesso negato, testo della notifica).
- Backup: nessuna modifica al formato (`kv` già incluso). Dopo `restoreBackup` si richiama il reschedule.

## Verifica

1. `scripts/test_reminders.js` (stesso schema degli altri test TS in `scripts/`): giornaliero → N trigger = N orari; schema a giorni scelti; più orari; conteggio pendenti; orari non validi scartati.
2. `npx tsc --noEmit` e `npx expo lint`.
3. Build di sviluppo su iOS e Android: creare un promemoria a pochi minuti da ora e verificare la ricezione; controllare il conteggio con `getAllScheduledNotificationsAsync`; provare permesso negato, riavvio app, ripristino backup e cambio lingua.
4. Non verificabile da codice: lo schema `WEEKLY` su iOS e il limite di 64 notifiche pendenti.

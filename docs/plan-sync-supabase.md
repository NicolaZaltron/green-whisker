# Piano: sincronizzazione di spesa e planner tra account (Supabase)

Stato: roadmap da approfondire prima di implementare. Piano separato dai promemoria (`docs/plan-reminders.md`).

## Contesto

Sincronizzare lista della spesa e planner tra account diversi con un provider esterno gratuito (candidato: Supabase, piano free).

Scelte già fatte:
- **Nucleo condiviso:** un "household" con più membri, due account modificano la stessa lista e lo stesso planner. Copre anche l'uso singolo (household di una persona).
- **Login email + password**, con conferma email spenta nella prima versione.

## Fatti verificati (docs Supabase)

- Piano gratuito: 500 MB di database, 50.000 MAU, **2 progetti attivi**. I progetti gratuiti **vanno in pausa dopo una settimana di inattività**: da gestire (avviso all'utente o ping periodico gratuito).
- Realtime Postgres Changes: 200 connessioni concorrenti sul piano gratuito, più che sufficienti per un nucleo familiare. Gli eventi DELETE non rispettano la RLS e richiedono `replica identity full`: si evita usando **soft delete** (`deleted_at`).
- RLS: abilitarla su ogni tabella, una policy per operazione, funzioni `security definer` con `search_path = ''` per il controllo di appartenenza. Mai `service_role` nel client.
- Client Expo: `@supabase/supabase-js`, `react-native-url-polyfill`, storage della sessione con `expo-sqlite/localStorage/install` (`expo-sqlite` è già una dipendenza), variabili `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Email: il mittente integrato è limitato a **2 messaggi all'ora e solo ai membri del team** ("not meant for production"). Con un SMTP personalizzato il limite predefinito sale a 30 all'ora. Reset password e conferma email richiedono un SMTP. Con la conferma email spenta la registrazione non invia nulla.

## Architettura proposta

- SQLite resta la fonte di verità dell'interfaccia (offline-first). Un livello di sync fa push e pull.
- Dati remoti:
  - `household`, `household_member(household_id, user_id, role)`, invito con codice;
  - `shopping_item` e `meal_plan` con `household_id`, `updated_at` (impostato dal server) e `deleted_at`;
  - policy RLS con helper `is_member(household_id)`;
  - migrazioni SQL versionate in `supabase/migrations/` nel repo.
- **Non si sincronizza il backup**: contiene le chiavi AI.
- Conflitti: ultimo scrittore per riga (`updated_at` del server). Cursore di pull per `updated_at`. Realtime come accelerazione, pull alla ripresa dell'app come rete di sicurezza.

## Ostacoli trovati nel codice (da risolvere prima)

1. **Nessuna migrazione incrementale locale.** Aggiungere colonne (`updated_at`, `deleted_at`) richiederebbe di aumentare `SCHEMA_VERSION` in `src/db/schema.ts`, che oggi *cancella tutti i dati* ricreando le tabelle. Passo 0: introdurre migrazioni additive che preservano i dati, oppure tabelle laterali con `CREATE TABLE IF NOT EXISTS` senza toccare quelle esistenti.
2. **Nessun `updated_at` né tombstone:** tutte le cancellazioni sono fisiche. Strada consigliata: trigger SQLite su `shopping_item` e `meal_plan` che scrivono in una tabella laterale `sync_outbox` (operazione, entità, id, timestamp). Così non dipende dai molti punti di scrittura (`src/db/shoppingDb.ts`, `src/db/plannerDb.ts`, `src/services/plannerService.ts`, `src/services/shoppingPlanSave.ts`).
3. **Id che cambiano.** Il consolidamento della spesa fa `DELETE … WHERE checked = 0` e reinserisce (`shoppingDb.ts`, ~riga 269). Il salvataggio bulk del planner fa delete + insert con un nuovo id (`plannerDb.ts`, ~riga 187). La sync deve tollerare delete + insert, oppure il bulk deve conservare l'id quando la chiave coincide.
4. **Riferimenti a dati non sincronizzati.** `meal_plan` ha chiavi esterne verso `recipe`, `ingredient` e `ready_meal`. Gli id creati dall'utente (`ing-…`, `rm-…`, `user-recipe-…`) non esistono sugli altri dispositivi.
   - Fase 1: spesa + voci del planner con riferimenti del seed oppure `out`.
   - Fase successiva: sincronizzare anche ingredienti, pronti e ricette creati dall'utente.
   - Al pull si riusa la logica del backup, che già filtra i riferimenti mancanti (`restoreBackup` in `src/services/backupService.ts`, `droppedPlannerEntries`).
   - Non ho verificato se tutti gli id dei seed di ingredienti e ricette siano slug stabili.
5. Il ramo web (localStorage) scrive in rami separati: all'inizio la sync è solo per dispositivi nativi.

## Fasi

0. Migrazioni locali additive, `sync_outbox` e trigger.
1. Progetto Supabase: schema SQL, RLS, funzioni di appartenenza.
2. Login email + password e creazione o ingresso nel nucleo (codice invito). Sezione "Account e sincronizzazione" in `src/components/ui/SettingsModal.tsx`, tra Dati e AI, con lo stesso schema della riga AI (una riga che apre una modale annidata).
3. Sync della spesa.
4. Sync del planner.
5. Entità create dall'utente (ingredienti, pronti, ricette).
6. Rifinitura: stato della sync, errori, pausa del progetto, cancellazione dei dati remoti, SMTP e reset password.

## Domande aperte

- Quali servizi SMTP gratuiti sono adatti (non verificato).
- Come gestire la pausa del progetto dopo una settimana di inattività.
- Come comportarsi nella fase 1 con le voci del planner che puntano a dati creati dall'utente.

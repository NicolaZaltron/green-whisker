# Piano: sincronizzazione di spesa e planner tra account (Supabase)

Stato: roadmap da approfondire prima di implementare. Piano separato dai promemoria (`docs/plan-reminders.md`).

## Contesto

Sincronizzare lista della spesa e planner tra account diversi con un provider esterno gratuito (candidato: Supabase, piano free).

Scelte già fatte:
- **Nucleo condiviso:** un "household" con più membri, due account modificano la stessa lista e lo stesso planner. Copre anche l'uso singolo (household di una persona).
- **Login email + password**, con conferma email spenta nella prima versione.
- **Progetto Supabase già creato.** Le chiavi vanno in `.env` (già ignorato da Git); in `.env.example` ci sono solo i nomi delle variabili, con valori vuoti.
- **Niente SMTP e niente email** per ora. Quindi niente reset password e niente conferma email: la fase 6 perde quei punti e restano in attesa.
- **Tabelle laterali** per lo stato di sync, non modifiche alle tabelle esistenti (vedi ostacolo 1 e 2).

## Fatti verificati (docs Supabase)

- Piano gratuito: 500 MB di database, 50.000 MAU, **2 progetti attivi**. I progetti gratuiti **vanno in pausa dopo una settimana di inattività**: da gestire (avviso all'utente o ping periodico gratuito).
- Realtime Postgres Changes: 200 connessioni concorrenti sul piano gratuito, più che sufficienti per un nucleo familiare. Gli eventi DELETE non rispettano la RLS e richiedono `replica identity full`: si evita usando **soft delete** (`deleted_at`).
- RLS: abilitarla su ogni tabella, una policy per operazione, funzioni `security definer` con `search_path = ''` per il controllo di appartenenza. Mai `service_role` nel client.
- Client Expo: `@supabase/supabase-js`, `react-native-url-polyfill`, storage della sessione con `expo-sqlite/localStorage/install` (`expo-sqlite` è già una dipendenza), variabili `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_KEY`.
- Email: il mittente integrato è limitato a **2 messaggi all'ora e solo ai membri del team** ("not meant for production"). Con un SMTP personalizzato il limite predefinito sale a 30 all'ora. Reset password e conferma email richiedono un SMTP. Con la conferma email spenta la registrazione non invia nulla.

## Dati utente (proposta)

Email e password non vanno nelle nostre tabelle. Le gestisce Supabase Auth nello schema `auth`, che non è esposto dall'API pubblica e non è leggibile dal client.

- `auth.users` (Supabase): `id` UUID, `email`, hash della password (bcrypt, mai in chiaro), metadati. Non la creiamo noi.
- `profiles`: tabella legacy non più usata e non ricreata. Il file SQL attuale la lascia intatta se presente, così rieseguirlo non cancella dati. L'id utente è `auth.users.id`, nessuna email nelle tabelle.
- `household`: `id`, `name`, `created_by`, `created_at`.
- `household_member`: `household_id`, `user_id`, `role`.
- `household_invite`: `code`, `household_id`, `expires_at`.
- `shopping_item`, `household_product` e `meal_plan`: colonne attuali più `household_id`, `updated_at` (impostato dal server), `deleted_at`.

Sul dispositivo la password non viene salvata: serve una sola volta al login. Resta solo il token di sessione gestito dal client Supabase, nel database locale. Il token va trattato come una credenziale: non va incluso nel backup.

## Architettura proposta

- SQLite resta la fonte di verità dell'interfaccia (offline-first). Un livello di sync fa push e pull.
- Dati remoti:
  - `household`, `household_member(household_id, user_id, role)`, invito con codice;
  - `shopping_item`, `household_product` e `meal_plan` con `household_id`, `updated_at` (impostato dal server) e `deleted_at`;
  - policy RLS con helper `is_member(household_id)`;
  - schema SQL in un solo file, `supabase/schema.sql`, idempotente e rieseguibile (non c'è una cartella di migrazioni).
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

## Decisioni sull'architettura

1. **Eco delle modifiche remote.** Fatto. `sync_control.applying` vale 1 mentre il pull scrive. I trigger lo controllano e non accodano. `runRemoteApply` va chiamata dentro la transazione che applica le righe, così un rollback azzera il flag.
2. **Cursore di pull.** Il trigger lato server usa `clock_timestamp()`, non `now()`. Il cursore è la coppia `(updated_at, id)`. Il pull rilegge una finestra di sicurezza di 10 secondi prima del cursore. Le scritture sono upsert idempotenti, quindi le righe rilette non creano problemi.
3. **Planner e id.** Il salvataggio bulk mantiene l'id quando la chiave (data, slot) non cambia. Un delete è una scrittura come le altre: vince chi ha `updated_at` più recente, cancellazioni comprese. Una modifica arrivata per una riga già cancellata più recentemente viene scartata.
4. **Primo collegamento.** Unione, mai sostituzione. Si accodano le righe locali e si scaricano quelle remote. Nessun delete automatico. Per le voci duplicate della spesa l'utente le elimina a mano.
5. **Backup e ripristino.** Il backup esclude le tabelle `sync_*`, il flag `sync_enabled` e il token di sessione. Il ripristino con sync attivo è trattato come modifica locale: i trigger accodano tutto e gli altri dispositivi ricevono lo stato ripristinato. Prima di eseguirlo l'app chiede conferma, perché sostituisce i dati di tutti i membri.
6. **RLS.** Ogni tabella ha `WITH CHECK` su insert e update, basato su `is_member(household_id)`. Un update non può cambiare `household_id`. Un test SQL dedicato, nella fase 1, prova che un utente non scrive nella famiglia di un altro.
7. **Progetto in pausa.** Nessun keepalive esterno nella prima versione. All'avvio, se il sync è attivo, l'app controlla il server. Se è irraggiungibile o in pausa, mostra "sincronizzazione sospesa, dati salvati sul dispositivo" e continua a funzionare offline. Il ripristino avviene dalla dashboard Supabase.
8. **Una famiglia per utente (v1).** Uscire e cancellare sono previsti:
   - `leave_household`: rimuove la propria appartenenza. Se era l'ultimo membro, la famiglia viene cancellata. Se era l'unico proprietario, passa al membro più vecchio. I dati già sul dispositivo restano lì, ma non sono più sincronizzati.
   - `delete_household`: solo il proprietario. Cancella la famiglia e i dati condivisi per tutti i membri, con conferma.
   - Se la famiglia sparisce mentre il sync è attivo (es. eliminata da un altro membro), il dispositivo disattiva il sync al controllo successivo. Un errore di rete non lo disattiva.
   - Schema: incluso in `supabase/schema.sql` (da rieseguire nel SQL Editor).
9. **Il seed vince sui prodotti utente a parità di nome** (decisione confermata dal proprietario del progetto).
   - Locale (seed update, `upsertIngredientsByName`): la riga utente con lo stesso nome viene fusa nel seed, non aggiornata con i dati del seed. Riferimenti del planner e alias utente passano al seed, poi la riga utente viene cancellata. Con sync attivo la cancellazione va sul server.
   - Pull (`src/services/syncEntities.ts`): un prodotto utente ricevuto con lo stesso nome di un ingrediente del seed viene fuso nel seed. Il remap `sync_remap` (id utente → id seed) riscrive i riferimenti del planner arrivati dopo. La riga utente viene cancellata sul server, così non torna indietro.
   - Creazione (`saveIngredient`): una nuova riga utente con un nome già presente nel seed viene rifiutata con `seed_name_conflict`, mostrato nella scheda ingredienti. Il ripristino del backup usa la stessa funzione: una riga in conflitto viene contata come non valida, e le voci del planner che la usano vengono scartate come già succede per gli altri riferimenti mancanti.
   - Implementato. Testato con SQLite reale e client finto: 17 controlli passati (invio, pull con nutrienti e alias, seed che vince, planner rimappato, alias passati al seed, nessun ritorno del duplicato, fusione locale).
   - Non testato: la fusione locale in `upsertIngredientsByName` (dipende da React Native), il rifiuto in creazione nell'app.

10. **Favoriti, note e varianti (decisioni del proprietario del progetto).**
   - Favoriti condivisi con la famiglia: tabella remota `favorite`, una riga per ricetta.
   - Note condivise con la famiglia: tabella `recipe_note`, vince l'ultima modifica.
   - Varianti di qualunque ricetta: origin `ai_variant`, sincronizzate come le ricette `ai`. Non entrano nella fusione per titolo (hanno il titolo dell'originale).
   - Ricette `file` con varianti: la variante si condivide, l'originale `file` no.
   - Filtro separato per le varianti in Esplora e nel Ricettario. Migrazione all'avvio: le varianti esistenti passano a `ai_variant`.

11. **Ordine e riprova.** Le entità si sincronizzano in ordine di dipendenza: ingredienti, pronti, prodotti di famiglia, ricette, favoriti, note, spesa, planner. Una riga che dipende da un riferimento non ancora presente (ricetta con un ingrediente mancante, planner con una ricetta mancante) finisce in `sync_deferred` e viene riprovata a ogni sync, fino a tre passate. Le righe non vengono più scartate: una ricetta aspetta tutti i suoi ingredienti, quindi nessuna riga va persa.
12. **Ricette come documento JSON.** Solo le ricette (`origin` `ai` e `ai_variant`) passano dal server come documento: tabella `recipe_doc` con `doc` (JSON con tutto il contenuto), `schema_version` e le date. Il server non legge il contenuto. Spesa, planner, ingredienti e pronti restano tabelle tipizzate: non ci sono scenari di cambio schema che lo giustifichino. Una ricetta con una versione dello schema non riconosciuta resta in attesa, senza essere letta male. Dimensione: le ricette del catalogo pesano 1–3 KB in JSON, ben sotto i limiti di una colonna `jsonb`. La tabella `recipe` del progetto (vecchio formato) non è più usata: si può eliminare a mano.
13. **Ritorno in app e promemoria di riapertura.** Ad ogni apertura: una richiesta anonima alla radice dell'API (mantiene il progetto gratuito attivo; non è verificato che Supabase la conti come attività). Una notifica locale due giorni dopo l'ultima apertura, a un orario casuale tra le 11:00 e le 21:59, con uno dei dieci ganci casuali (in `reengagement.*` nelle traduzioni). Programmata solo se l'utente ha concesso esplicitamente il permesso: su iOS il permesso provvisorio non basta. Il promemoria non chiede il permesso.

## Revisione 2

- Il pull conta come modifica solo le righe davvero cambiate rispetto a quanto già applicato: le letture ripetute della finestra di sicurezza non fanno ricaricare le schermate.
- Le righe inviate dal dispositivo registrano l'orario di aggiornamento restituito dal server, così la propria scrittura non torna come cambiamento.
- L'invio è isolato per riga: un errore del server su una riga non blocca le altre, e la riga rifiutata resta in coda.
- La sezione Sincronizzazione mostra l'esito dell'ultimo giro, il numero di elementi in attesa e, con "Mostra dettagli", quale riferimento manca per ciascuno.
- Il trascinamento verso il basso sulla spesa e sul planner sincronizza prima di ricaricare.
- Quando arrivano ricette, il catalogo ricarica solo quelle cambiate.
- Un errore di accesso (password sbagliata) mostra un messaggio chiaro e non viene registrato come errore del sync.
- Ogni nuovo invito cancella quelli precedenti della stessa famiglia.
- Favoriti e note di una ricetta fusa nel seed passano alla ricetta del seed.
- Test: `npm run test:sync`, 22 controlli su motore, fusioni, seed, riprova, varianti, notifiche di tempi.


## Fasi

0. **Fatta.** In `src/db/syncSchema.ts`: `enableSync` crea le tabelle `sync_outbox` (coda delle modifiche) e `sync_state` (ultimo `updated_at` dal server, vuota per ora), crea i trigger di insert/update/delete su `shopping_item` e `meal_plan`, accoda le righe già presenti e imposta il flag `sync_enabled` in `kv_store`. `disableSync` rimuove trigger e tabelle e lascia intatti i dati. Nulla viene creato all'avvio, quindi chi non attiva il sync non ha overhead. `SCHEMA_VERSION` invariato. Verificato con SQLite in memoria: attivazione, doppia attivazione senza duplicati, registrazione di delete, disattivazione con dati conservati, riattivazione. Da chiamare dentro `runWrite`. Non verificato nell'app su dispositivo.
1. **Fatta e verificata sul progetto reale.** Ora in `supabase/schema.sql` (fonte unica, idempotente): tabelle, trigger `updated_at` lato server, `is_member`, funzioni `create_household`, `create_invite`, `join_household`, policy RLS per ogni operazione, grant di tabella per `authenticated`. Il client non scrive in `household`, `household_member` e `household_invite`: passa dalle funzioni. Verifica via API con 14 controlli (isolamento tra famiglie, inviti, anon, delete fisico, `updated_at`), tutti passati. Il test SQL su Postgres locale non è stato eseguito e i file sono stati rimossi. Dati di prova da ripulire nel progetto con le istruzioni fornite.
2. **Implementata, non testata sul dispositivo.** Client in `src/services/supabaseClient.ts` (sessione in `expo-sqlite/localStorage`, un file separato da `greenwhisker.db`, quindi fuori dal backup). Servizio in `src/services/syncAccount.ts`: accesso, registrazione, creazione o ingresso nella famiglia, `activateSync` e `signOutAccount`. Sezione in `src/components/SyncAccountSection.tsx`, aperta dalla riga "Account e sincronizzazione" nelle Impostazioni. Il sync è attivato solo con un'azione esplicita, dopo aver scelto la famiglia. Uscire disattiva il sync. Backup: il flag `sync_enabled` non viene esportato né sovrascritto dal ripristino. Reset dati: cancella anche la sessione. Verificato: `tsc`, lint invariato, bundle Android esportato. Lo stato di sync in attesa di push/pull è coerente con la fase 3: fino ad allora l'outbox si accumula senza essere svuotata.
3. **Implementata, non testata con l'app né sul progetto reale.** Motore generico in `src/services/syncEngine.ts`, con la configurazione per tabella in `src/services/syncEntities.ts` (dalla fase 4 gestisce anche il planner):
   - Invio: per ogni riga conta solo l'ultima operazione in outbox. Upsert con `deleted_at` a null; delete come cancellazione logica. Rimuove dalla coda solo le voci già inviate.
   - Ricezione: cursore `(updated_at)` in `sync_cursor`, con margine di 10 secondi, pagine da 500. Applicazione in una transazione con `runRemoteApply`, quindi nessun eco nella coda.
   - Una riga con modifica locale non ancora inviata non viene sovrascritta dal pull.
   - Esecuzione: al ritorno dell'app in primo piano e ogni 60 secondi (`src/services/syncScheduler.ts`), più subito dopo l'attivazione.
   - Test: copia del motore con client Supabase finto e SQLite reale: 10 controlli passati (invio, ricezione senza eco, delete in entrambe le direzioni, cursore). Il ramo "modifica locale in attesa" non è esercitato a fondo.
   - Limite: la lista non si aggiorna da sola quando arrivano dati dal pull finché la schermata non viene ricaricata.
4. **Implementata, come la fase 3 non testata con l'app.**
   - Salvataggio bulk del planner (`src/db/plannerDb.ts`): se esiste già una voce con la stessa chiave (data, slot, tipo, ricetta/piatto), mantiene il suo id. Il sync vede così un aggiornamento, non cancellazione più nuova riga.
   - Pull del planner: una voce si applica solo se ricetta, ingrediente e piatto pronto che usa esistono sul dispositivo. Altrimenti è saltata (es. un piatto creato da un altro membro, fino alla fase 5). Il cursore avanza comunque.
   - Test: motore con client finto e SQLite reale. Verificati invio, pull con e senza riferimenti noti, delete nelle due direzioni, nessun eco, cursore per tabella. Un controllo del test aveva un'attesa sbagliata (3 righe, non 4); gli altri 9 passano.
   - Non testato: il salvataggio bulk di `plannerDb.ts` (importa React Native, non eseguibile fuori dall'app).

**Regola:** ogni modifica allo schema Supabase va fatta in `supabase/schema.sql` e il file va rieseguito sul progetto. Ogni modifica al sync va riportata in questo piano.
5. Entità create dall'utente (ingredienti, pronti, ricette).
   - **Ingredienti: fatti** (`ingredient` in `schema.sql`, con nutrienti e alias come colonne JSON). Solo `source = 'user'` viene sincronizzato. Trigger su `ingredient`, `ingredient_nutrition` e `ingredient_alias`. Regola del seed: decisione 9.
   - **Pronti: fatti.** `ready_meal` in `schema.sql`. Solo i pronti non del seed passano dal server (il seed si riconosce dal file dati). Regola del seed applicata. Fusione nel seed sia dal pull sia dal seed locale.
   - **Ricette: fatte, solo origin `ai`** (create con il magic importer). Le ricette `bundled` (seed) e `file` (importate a mano) restano sul dispositivo. Corpo e righe ingredienti in JSON sul server. Fusione nel seed per titolo uguale. Riferimenti a ingredienti assenti: la riga viene saltata, la ricetta resta in attesa e viene riprovata nei sync successivi. Le ricette `file` non sincronizzate restano indietro quando si cambia dispositivo; favoriti e note invece sono condivisi.
   - **Revisione.** Fusione: le righe di `recipe_ingredient` passano al seed (prima venivano cancellate in cascata). Figlie degli ingredienti (nutrienti, alias): accodate solo se il genitore è un prodotto utente. Il pull emette un evento per tabella: lista della spesa, planner e catalogo si aggiornano da soli. Inviti: ogni nuovo invito cancella i precedenti della famiglia. La tabella legacy `profiles` non è usata; il file SQL attuale non la elimina durante le riesecuzioni. Documenti ricetta (`recipe_doc`): ripuliti all'ingresso e in `RECIPE.apply` da `nutrition`, `nutrition_original_index` e `ingredients_by_section`. Test: `npm run test:sync`.
6. Rifinitura. Fatti: stato della sync con errori ed elementi in attesa, ping di riapertura e promemoria (decisione 13). Esclusi per scelta: SMTP e reset password. Ancora da fare: cancellazione dei dati remoti alla disattivazione (oggi restano sul server).
7. **Dispensa: implementata e verificata nel codice.** La tabella locale `household_product` tiene identità stabile, scorta e unità, soglia di riacquisto, conteggio degli episodi in lista e dei trasferimenti alla dispensa. Il conteggio in lista aumenta quando il prodotto passa da assente a presente nella lista non spuntata; consolidamenti e aggiunte duplicate durante lo stesso episodio non lo incrementano. La scorta e i conteggi sono sincronizzati tra membri tramite l'entità omonima; come concordato, se due dispositivi modificano la stessa riga vince l'ultimo push. La migrazione SQLite da versione 5 a 6 conserva i dati esistenti; anche le installazioni con sync già attivo aggiornano outbox e trigger senza perdere cursori o server stamps. `supabase/schema.sql` include tabella, trigger, limiti, grant, RLS e pulizia dei tombstone. Dopo il controllo statico dei campi locali/remoti, si può eseguire per intero in **Supabase Dashboard → SQL Editor**. Verifiche locali: `npm test`, `npm run lint`, `npx tsc --noEmit` e `git diff --check` passati. Non è stato applicato al progetto remoto né validato da un PostgreSQL locale o su dispositivo in questa revisione.

## Domande aperte

- SMTP: escluso per la prima versione (nessuna email).
- Pausa del progetto: gestita con il ping di riapertura e il promemoria (decisione 13); il ripristino è dalla dashboard.
- Voci del planner che puntano a dati non ancora presenti: risolto con la coda di riprova (decisione 11).
- Aperti: fusione locale delle ricette con lo stesso titolo sullo stesso dispositivo; ricette `file` non sincronizzate; verifica sul dispositivo del ping di riapertura come attività per Supabase.

- **Sicurezza e limiti di dimensione**: vedi sezione `-- Limiti di dimensione (anti abuso)` in `supabase/schema.sql` (vincoli `not valid` su `recipe_doc`, `recipe_note`, `shopping_item`, `household_product`, `meal_plan`, `ingredient`, `ready_meal`).

## Decisioni architetturali (confermate)

- **Politica dei conflitti del sync**: resta *last-push-wins* (vince l'ultimo dispositivo che esegue il push).
- **Dispensa e svuotafrigo**: la dispensa è una vista della schermata Spesa. Le sue voci alimentari inizializzano la selezione temporanea dello svuotafrigo; togliere una chip dalla ricerca non modifica la scorta salvata. Unità non confrontabili non producono l'avviso di scorta bassa.
- **Pulizia `deleted_at` sul server**: eliminazione periodica delle righe cancellate da oltre **180 giorni** (vedi funzione `cleanup_deleted_rows` in `supabase/schema.sql`).
- **Chiavi AI sul web**: restano in `localStorage` per uso personale.
- **Frequenza di sync**: resta il pull ogni 60 s (con cache di `getSyncState` a 10 minuti).

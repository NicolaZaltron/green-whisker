# Piano: pulizia dei campi nostri non usati nelle ricette (db + json + utility)

## Come si esegue

- **Solo Haiku.** L'esecuzione usa solo il modello Haiku: nessun sub-agent su altri modelli, e se serve un sub-agent si indica `model: haiku`. La sessione è già impostata su Haiku 5.5.
- **Passo 0, prima di ogni modifica al codice:** copiare questo piano in `docs/plan-recipe-cleanup.md` (stesso contenuto, senza questa sezione se preferisci), così resta nel repository e si può aggiornare man mano, come per `docs/plan-sync-supabase.md`. Poi seguire l'ordine di esecuzione sotto.
- Ad ogni passo: `npx tsc --noEmit`, `npx expo lint` e i test del passo prima di passare al successivo. Niente commit senza richiesta esplicita.

## Contesto

Il ricettario personale (`assets/ricette.json`, 835 ricette) e il seed (`src/data/bundledRecipes.json`, 117) contengono dati che l'app non legge mai: il blocco `nutrition` (stime nutrizionali per porzione e metadati) e `nutrition_original_index` dentro le righe di `detailed_ingredients`. Pesano circa il 16-18% del file e finiscono anche nel database locale (`recipe.summary_json`, `recipe_body.body_json`) e nei documenti sincronizzati (`recipe_doc`). Il calcolo nutrizionale dell'app parte dagli ingredienti, non da questi campi (verificato: nessuna lettura in `src/` né `scripts/`).

Vincolo del progetto: restare compatibili con il formato originale di verosedai, e i vecchi JSON devono continuare a importarsi. `ingredients`, `ingredients_by_section` e `detailed_ingredients` sono campi originali, quindi ho verificato nel codice del fork (commit `4ac08a6`, letto con `git grep` in sola lettura) se l'app originale li usava davvero:

- **`ingredients_by_section`: mai letto.** Nel tipo è opzionale; nel codice del fork compare solo in scrittura (importatore e parser dell'IA). L'app originale funzionava senza. Nel codice attuale è ancora solo scritto, mai letto. È l'unico dei tre che si può togliere senza problemi di compatibilità.
- **`detailed_ingredients`: opzionale ma usato.** Nel fork lo leggono la scheda (scalatura porzioni e raggruppamento per sezione), il planner e la lista della spesa (`plannerService.ts:927`). Si tiene.
- **`ingredients` (lista di testi): obbligatorio e usato.** Nel fork il tipo lo richiede, lo leggono la ricerca (`searchService`, peso 0,3), i preferiti (`favorites.tsx:59`, senza controllo: se manca va in errore), la dispensa, la condivisione, ed è il ripiego quando manca `detailed_ingredients`. Nel nostro codice è inoltre l'indice leggero dentro `summary_json` (i riepiloghi escludono per scelta `detailed_ingredients`), quindi toglierlo dal database non farebbe risparmiare spazio e toglierlo dai file esportati romperebbe l'import nell'app originale. Si tiene.

Quindi si toglie anche `ingredients_by_section`, non `ingredients` né `detailed_ingredients`.

Scelte confermate dal proprietario: si toglie **tutto il blocco `nutrition`** (con archivio separato delle stime), e l'app **ripulisce ogni ricetta in ingresso** (file vecchi, backup, sincronizzazione).

## Cosa si rimuove e cosa no

- Si rimuove: `recipe.nutrition` (intero), `detailed_ingredients[].nutrition_original_index` (nostri, non usati) e `recipe.ingredients_by_section` (originale ma mai letto, interamente ricavabile da `detailed_ingredients`). Risparmio atteso circa 21-23% sul file personale.
- Non si tocca: `ingredients`, `detailed_ingredients` e il resto del formato originale; i campi nostri usati dall'app (`diet`, `diet_source`, `origin`, `modified`, `variant_of`, `created_at`, `updated_at`, `ingredient_id`).
- Compatibilità: i file originali e quelli vecchi si importano come prima; i campi da rimuovere, se presenti, vengono scartati all'ingresso. I file esportati dall'app non contengono più `ingredients_by_section`, che nell'app originale è opzionale e mai letto.
- `assets/ricette.example.json` e `recipe-example.json` (riferimento del formato originale) restano invariati: l'app li accetta e scarta `ingredients_by_section`.

## Ordine di esecuzione (come richiesto)

1. Modulo puro + utility + test (non tocca l'app).
2. Pulizia all'ingresso + migrazione del database.
3. Pulizia dei JSON (seed nel repo, ricettario personale in `work/`).
4. Test manuale dell'app.
5. Reimport delle ricette da JSON.

## 1. Modulo puro e utility

- **`src/utils/recipeCleanup.ts`** (nuovo, nessun import oltre ai tipi, eseguibile sotto Node):
  - `stripForkOnly(recipe)`: copia senza `nutrition`, senza `ingredients_by_section` e senza `nutrition_original_index` negli elementi di `detailed_ingredients`; invariata se non c'è nulla da togliere. L'archivio dell'utility conserva solo `nutrition` e gli indici: `ingredients_by_section` è ricavabile da `detailed_ingredients` e non serve archiviarlo.
  - `extractArchive(recipe)`: `{ nutrition, original_indexes }` di ciò che verrebbe tolto (per l'archivio).
- **`scripts/clean-recipes.cjs`** (nuovo; sostituisce `scripts/strip-recipe-nutrition.cjs`, non tracciato, da eliminare):
  - `node scripts/clean-recipes.cjs <input.json> <output.json> [--archive <file>] [--dry-run]`.
  - Accetta array (catalogo) o oggetto singolo (forma di `recipe-example.json`); mantiene forma, indentazione e a-capo finale; rifiuta output = input; deterministico, senza rete.
  - Carica il modulo `.ts` con l'hook `ts.transpileModule` già usato in `scripts/test_recipe_validation.js:5-14`.
  - Verifica interna: ogni ricetta pulita deve essere uguale all'originale meno i campi rimossi, altrimenti esce con errore. Stampa il report (ricette toccate, byte prima/dopo, percentuale).
  - `--archive`: scrive `{ <id>: { nutrition, original_indexes } }`. Percorso consigliato `work/archive/` (già ignorato da `.gitignore` con `/work/`).
- `package.json`: script `clean:recipes` e `test:recipes`.

## 2. Pulizia all'ingresso e migrazione del database

- **Ingresso**: `normalizeImported` (`src/services/catalogFormat.ts:110`) chiama `stripForkOnly`. È il punto comune di `applyCatalogImport` (`recipeBookService.ts:54`), quindi copre import da file, ripristino backup (`backupService.ts:133`), seed delle ricette predefinite e aggiunta rapida.
- **Sincronizzazione**: in `RECIPE.apply` di `src/services/syncEntities.ts` si ripuliscono `d.summary` e `d.body` prima di scrivere (la pull scrive direttamente in SQL e non passa da `normalizeImported`). Nessun cambio di `RECIPE_DOC_VERSION`.
- **Migrazione una tantum**: nuovo `src/services/recipeCleanupService.ts`.
  - Funzione di base `cleanupRecipeRows(db)`: legge solo le righe che contengono i campi (`summary_json LIKE '%"nutrition"%'`, `body_json LIKE '%nutrition_original_index%'`), applica `stripForkOnly` e fa `UPDATE` delle sole colonne JSON, in `runQueuedTransaction`. Non tocca colonne indice, `updated_at` né `recipe_ingredient`.
  - La guardia `LIKE` include anche `ingredients_by_section` (sta in `body_json`).
  - Wrapper `cleanupRecipesV1()`: protetto da `getSeedVersion('recipe_cleanup')` / `setSeedVersion` (`src/db/seedMeta.ts`, funziona anche su web). Su web senza SQLite lavora su `gw_catalog` con `getWebData/setWebData`.
  - Aggancio in `src/app/_layout.tsx` `prepare()`: dopo `initDatabase()` (riga ~95) e prima di `loadCatalog()` (riga ~104), in try/catch con `console.warn`, come i seed.
- **Smettere di scrivere `ingredients_by_section`**:
  - `src/components/MagicRecipeImporterModal.tsx` (righe ~417 e ~462): togliere il campo dalle ricette costruite.
  - `src/services/aiService.ts`: togliere l'output `ingredients_by_section` (riga ~981) e il calcolo `bySection` rimasto senza uso (righe ~838-873). L'ingresso legacy `parsed.ingredients_by_section` / `ingredienti_per_sezione` (riga ~941) resta, perché alimenta `detailed_ingredients` quando l'IA restituisce solo le sezioni.
  - `src/types/recipe.ts`: togliere il campo da `Recipe` e da `RECIPE_BODY_KEYS` (riga 72); `IngredientSection` si rimuove solo se resta senza uso.
- **Seed**: NON si alza `BUNDLED_RECIPES_SEED_VERSION` (2). Un nuovo seed con `overwrite` sostituirebbe le modifiche fatte dall'utente alle ricette predefinite. Il database dei dispositivi esistenti lo pulisce la migrazione.
- Effetto collaterale accettabile: con il sync attivo, i trigger su `recipe`/`recipe_body` mettono in coda le ricette `ai` ripulite, e il server riceve documenti più piccoli una volta sola.

## Schema e richieste inviate all'IA (verificato, nessuna modifica alle richieste)

- **Estrazione ricetta** (`src/services/aiService.ts`): lo schema di risposta `RECIPE_RESPONSE_SCHEMA` (riga ~387) e le istruzioni chiedono solo `detailed_ingredients` (sezione, quantità, unità, nome), `diet` e gli altri campi che l'app usa. Non chiedono `nutrition`, `nutrition_original_index`, `ingredients` né `ingredients_by_section`; le istruzioni dicono anzi di non produrre valori nutrizionali (riga ~320). L'app ricava localmente `ingredients` e `ingredients_by_section` dalla risposta (`parseRecipe`, righe ~943-987). Quindi lo schema inviato a Gemini resta com'è: cambia solo ciò che l'app costruisce dopo (si toglie l'output `ingredients_by_section`, vedi punto 2).
- **Generazione varianti** (`src/services/variantService.ts`, `recipeForPrompt`): invia già solo titolo, porzioni, tempi, ingredienti, istruzioni e consigli. I campi da rimuovere non arrivano al modello. La variante è costruita da `adapted` (risposta dell'IA) con `buildVariantRecord`, non copiando campi dall'originale, e `saveVariant` non passa da `normalizeImported`: per le varianti basta quindi smettere di generare `ingredients_by_section`.
- Nota: nelle istruzioni dell'estrazione la numerazione salta da 15 a 17 (il vecchio punto 16 era `ingredients_by_section`, tolto in passato dalla richiesta). Non lo rinumero: sarebbe una modifica del testo inviato al modello senza beneficio.
- Controllo a fine lavoro: `grep -n "nutrition\|ingredients_by_section" src/services/aiService.ts` deve mostrare solo la riga delle istruzioni "Do not output nutritional values" e la lettura legacy in ingresso (`parsed.ingredients_by_section`, che serve ad alimentare `detailed_ingredients`).

## 3. Pulizia dei JSON

- `src/data/bundledRecipes.json` (490 occorrenze di `nutrition_original_index`): ripulito con l'utility e sostituito nel repo; revisione con `git diff --stat`.
- `assets/ricette.json` (personale, ignorato da Git): l'originale non si modifica. Output in `work/cleaned/ricette.json` più archivio in `work/archive/ricette-nutrition-archive.json`. La copia originale resta anche in `work/backup-ricette/`.

## 4. Test automatici (nuovo `tests/recipes/`)

Stesso schema di `tests/sync` (node:test, hook `tests/sync/register.mjs`); `tsconfig.json` esclude già `tests`.

- Fixture compatibilità: `upstream-recipe-example.json` e `upstream-ricette.example.json` ricavati da `git show 4ac08a6:recipe-example.json` e `git show 4ac08a6:assets/ricette.example.json`. Fixture sintetica `fork-era-sample.json` scritta a mano (finta, con `nutrition` e `nutrition_original_index`), per non copiare testi di ricette di terzi.
- Controlli:
  - gli esempi originali passano `invalidReason` prima e dopo; la pulizia li cambia solo togliendo `ingredients_by_section` (il resto è identico, `ingredients` e `detailed_ingredients` compresi); importandoli si ottiene lo stesso numero di ricette;
  - un esempio senza `ingredients_by_section` (come l'esportazione nuova) passa `invalidReason` e si importa;
  - la fixture nostra: la pulizia toglie esattamente `nutrition`, `nutrition_original_index` e `ingredients_by_section`, il risultato passa `invalidReason`, ed è idempotente;
  - `parseCatalogText` importa sia il vecchio file sia quello pulito con lo stesso numero di ricette;
  - `normalizeImported` scarta i campi;
  - `cleanupRecipeRows` su SQLite in memoria (`node:sqlite`): righe con i campi ripulite, righe senza invariate, colonne indice invariate, seconda esecuzione senza effetti;
  - CLI: forma e indentazione conservate, rifiuto di output = input, archivio corretto, codici di uscita.
- Regressione: `node scripts/test_catalog.js` (contiene test su `normalizeImported`, righe ~114-178), `node scripts/test_recipe_validation.js`, `npm run test:sync`.

## 5. Test manuale e reimport

1. Prima del primo avvio: esporta un backup dall'app (rete di sicurezza).
2. Avvia l'app sul database esistente: la migrazione gira una volta. Controlla elenco ricette, ricerca, scheda, porzioni, planner, lista della spesa, tab Nutrizione, condivisione, generazione di una variante, backup ed esportazione, e (se il sync è attivo) lo stato in Impostazioni.
3. Reimport: dal ricettario, importa prima il vecchio `assets/ricette.json` (deve importarsi e restare pulito), poi `work/cleaned/ricette.json` (stesso numero di ricette, nessuna non valida).
4. Solo dopo la tua conferma, sostituisci `assets/ricette.json` con la versione pulita.

## 6. Documentazione

- `docs/APP_REFERENCE.md` (righe ~49 e ~116): il blocco `nutrition` non c'è più; descrivi utility e archivio.
- `README.md` (sezione dello schema ricetta, riga ~263): `ingredients_by_section` è accettato ma ignorato; `nutrition` e `nutrition_original_index` sono scartati all'import; nota sull'utility.
- `docs/plan-sync-supabase.md`: una riga nella revisione (documenti ricetta ripuliti).

## File principali

Nuovi: `src/utils/recipeCleanup.ts`, `src/services/recipeCleanupService.ts`, `scripts/clean-recipes.cjs`, `tests/recipes/*`. Modificati: `src/services/catalogFormat.ts`, `src/services/syncEntities.ts`, `src/app/_layout.tsx`, `src/services/aiService.ts`, `src/components/MagicRecipeImporterModal.tsx`, `src/types/recipe.ts`, `package.json`, `src/data/bundledRecipes.json`, documentazione. Eliminato: `scripts/strip-recipe-nutrition.cjs`.

## Verifica

- `npx tsc --noEmit`, `npx expo lint`, `npm run test:recipes`, `npm run test:sync`, `node scripts/test_catalog.js`, `node scripts/test_recipe_validation.js`.
- Utility su `assets/ricette.json` con `--dry-run`: ricette toccate = 835, nessun errore di verifica; poi con `--archive`.
- Controllo dell'output pulito: `parseCatalogText` dà 835 ricette, 0 non valide, stessi id.
- Prova su dispositivo con l'elenco del punto 5.

## Rischi

- La migrazione non è reversibile sul database: la rete di sicurezza è il backup dell'app, l'archivio delle stime e `work/backup-ricette/`.
- Un file di un'altra fonte con una chiave `nutrition` propria perderebbe quel campo all'import: oggi nel formato originale non esiste.
- Un'ipotetica versione futura dell'app originale che leggesse `ingredients_by_section` non troverebbe il campo nei nostri file esportati. Oggi nel fork originale non lo legge nessuno, quindi il rischio è teorico.
- Non fa parte di questo piano togliere `ingredients` dai file: richiederebbe di derivarlo da `detailed_ingredients` all'import e romperebbe la compatibilità con l'app originale. Resta una possibile ottimizzazione futura (circa 4%).

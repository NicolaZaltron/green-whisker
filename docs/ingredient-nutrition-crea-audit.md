# Audit dei valori nutrizionali incompleti nel seed

Verifica svolta il 16 dicembre 2026 su tutti i **1.092** prodotti in `src/data/ingredients.seed.json`. Il dettaglio riga per riga, con campi mancanti prima e dopo e link alle schede CREA usate, è nel [CSV di audit](ingredient-nutrition-crea-audit.csv).

## Fonte italiana consultata

La fonte ufficiale individuata è la [Tabella di composizione degli alimenti del CREA](https://www.crea.gov.it/-/tabella-di-composizione-degli-alimenti), consultabile nell’[archivio AlimentiNutrizione](https://www.alimentinutrizione.it/tabelle-nutrizionali/). La versione consultata è l’**Aggiornamento 2019**. Nelle pagine pubbliche consultate non ho trovato un download strutturato CSV/XLSX: i dati sono pubblicati come schede ricercabili alimento per alimento.

Il portale dichiara i valori liberamente consultabili e chiede di rispettare la proprietà intellettuale e citare la fonte; le pagine indicano che i dati non vanno riprodotti senza chiara indicazione della fonte originale. Per questo ogni valore importato ha il link puntuale alla scheda CREA in `nutrition.sources`, oltre a una nota di provenienza.

La pagina CREA di presentazione precisa che i valori sono medi di riferimento per **100 g di parte edibile**, indicativi e soggetti a variabilità naturale e di preparazione. La tabella non va interpretata come etichetta esatta di ogni marca o ricetta.

## Esito sul seed

- Profili `nutrition` assenti: **107 → 84**. Sono stati creati 23 profili canonici; i valori già presenti nel campo legacy `nutrients` sono stati mantenuti quando la corrispondenza CREA non era diretta.
- Prodotti senza almeno uno dei quattro macronutrienti principali (`kcal`, proteine, carboidrati, grassi): **279 → 204**. Il miglioramento combina l’importazione CREA e la normalizzazione in profili strutturati di valori legacy già presenti.
- Profili con almeno un campo nullo fra i 16 nutrienti gestiti dall’app dopo l’audit: **1092**. Il dato è atteso: la tabella CREA non fornisce iodio e non fornisce un totale omega-3 compatibile con lo schema.
- Schede CREA collegate a prodotti: **97** (55 corrispondenze dirette e 42 riferimenti rappresentativi).

Le schede CREA hanno riempito **336 campi prima nulli** e sostituito **54 valori numerici legacy** in profili senza una scheda nutrizionale utilizzabile o con una scheda completamente vuota. I valori non nulli dei profili già popolati sono stati conservati. I prodotti rappresentativi sono marcati nel CSV e nelle note del singolo ingrediente.

### Campi nulli rimasti per nutriente

| Nutriente | Prima | Dopo |
| --- | ---: | ---: |
| Energia (kcal) | 149 | 124 |
| Proteine | 169 | 144 |
| Carboidrati disponibili | 267 | 192 |
| Lipidi | 239 | 188 |
| Grassi saturi | 311 | 288 |
| Zuccheri solubili | 313 | 255 |
| Fibra totale | 224 | 181 |
| Sale equivalente | 325 | 274 |
| Omega-3 | 912 | 912 |
| Calcio | 467 | 438 |
| Ferro | 497 | 461 |
| Potassio | 488 | 454 |
| Zinco | 522 | 500 |
| Iodio | 1091 | 1091 |
| Vitamina B2 | 526 | 497 |
| Vitamina C | 535 | 493 |

Il calo di 23 null per `grassi_saturi` deriva dalla normalizzazione di valori legacy già presenti in profili che mancavano; **non** da dati CREA. La tabella sotto riporta i dati per acidi grassi in percentuale dei lipidi, non in grammi per 100 g.

## Regole usate per importare i dati

- Energia, proteine, carboidrati disponibili, lipidi, zuccheri solubili, fibra totale, calcio, ferro, potassio, zinco, riboflavina (B2) e vitamina C sono stati mappati direttamente quando presenti nella scheda.
- Il CREA riporta sodio, non “sale”: dove il campo era nullo ho salvato l’equivalente di sale con la conversione `sodio (mg) × 2,5 / 1000` in grammi.
- I valori `tr` (nutriente presente in tracce), i campi non riportati e i valori non determinabili restano `null`; non sono stati trasformati in zero.
- Iodio non è disponibile nelle schede consultate. Il profilo degli acidi grassi è espresso in percentuale dei lipidi: non è stato convertito in grammi di grassi saturi o omega-3 per evitare una falsa equivalenza.
- Ho usato corrispondenze rappresentative solo quando il prodotto del seed è generico o la tabella non distingue varietà/stato; questi casi sono espliciti nel CSV e nella nota di provenienza. I prodotti commerciali e le preparazioni non equivalenti sono rimasti incompleti.
- Quando è stata creata una scheda, la porzione `per_serving` usa la porzione già definita dall’app (o il riferimento a 100 g), non la porzione alimentare CREA.

## Limiti concreti

Il dataset non copre tutte le 1.092 voci: molti ingredienti recenti, prodotti vegetali di marca, aromi, miscele, preparazioni casalinghe e alimenti molto specifici non hanno una corrispondenza affidabile. Per questi casi i valori non coperti restano incompleti, anche se la voce ha ricevuto alcuni dati CREA su campi mancanti. L’aggiornamento 2019 può inoltre essere meno rappresentativo dei prodotti attuali e delle etichette commerciali.

## Alias aggiunti dalle denominazioni CREA

Per i prodotti con corrispondenza CREA **diretta** ho aggiunto come alias la denominazione ufficiale quando non era già coperta dal nome o dagli alias esistenti e non collideva con un altro prodotto del seed. Sono stati aggiunti 30 alias; il dettaglio con prodotto, denominazione e scheda CREA è nel [CSV degli alias](ingredient-aliases-crea-audit.csv). Le corrispondenze rappresentative non sono state usate per creare alias.

Le denominazioni CREA che possono puntare a più ingredienti o già identificano un prodotto distinto sono state omesse, così da non introdurre alias ambigui o falsi match.

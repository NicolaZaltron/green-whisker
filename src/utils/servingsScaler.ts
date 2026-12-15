import type { Recipe, IngredientItem } from '../types/recipe';

export interface ScaledIngredientResult {
  formattedText: string;
  scaledAmount: number | null;
  unit: string;
  name: string;
}

const UNIT_PLURALS: Record<string, { singular: string; plural: string }> = {
  rotolo: { singular: 'rotolo', plural: 'rotoli' },
  rotoli: { singular: 'rotolo', plural: 'rotoli' },
  cucchiaio: { singular: 'cucchiaio', plural: 'cucchiai' },
  cucchiai: { singular: 'cucchiaio', plural: 'cucchiai' },
  cucchiaino: { singular: 'cucchiaino', plural: 'cucchiaini' },
  cucchiaini: { singular: 'cucchiaino', plural: 'cucchiaini' },
  spicchio: { singular: 'spicchio', plural: 'spicchi' },
  spicchi: { singular: 'spicchio', plural: 'spicchi' },
  vasetto: { singular: 'vasetto', plural: 'vasetti' },
  vasetti: { singular: 'vasetto', plural: 'vasetti' },
  fetta: { singular: 'fetta', plural: 'fette' },
  fette: { singular: 'fetta', plural: 'fette' },
  bicchiere: { singular: 'bicchiere', plural: 'bicchieri' },
  bicchieri: { singular: 'bicchiere', plural: 'bicchieri' },
  bustina: { singular: 'bustina', plural: 'bustine' },
  bustine: { singular: 'bustina', plural: 'bustine' },
  pizzico: { singular: 'pizzico', plural: 'pizzichi' },
  pizzichi: { singular: 'pizzico', plural: 'pizzichi' },
  mazzetto: { singular: 'mazzetto', plural: 'mazzetti' },
  mazzetti: { singular: 'mazzetto', plural: 'mazzetti' },
  ciuffo: { singular: 'ciuffo', plural: 'ciuffi' },
  ciuffi: { singular: 'ciuffo', plural: 'ciuffi' },
  foglia: { singular: 'foglia', plural: 'foglie' },
  foglie: { singular: 'foglia', plural: 'foglie' },
  scatoletta: { singular: 'scatoletta', plural: 'scatolette' },
  scatolette: { singular: 'scatoletta', plural: 'scatolette' },
  panetto: { singular: 'panetto', plural: 'panetti' },
  panetti: { singular: 'panetto', plural: 'panetti' },
  barattolo: { singular: 'barattolo', plural: 'barattoli' },
  barattoli: { singular: 'barattolo', plural: 'barattoli' },
  bottiglia: { singular: 'bottiglia', plural: 'bottiglie' },
  bottiglie: { singular: 'bottiglia', plural: 'bottiglie' },
  bustina_lievito: { singular: 'bustina', plural: 'bustine' }
};

/**
 * Scales an ingredient dose according to the scale factor
 */
// Unit in the singular or plural form for an amount: singular for 1 and the fractions 1/4, 1/2, 3/4
export function unitWordForAmount(unit: string | undefined, amount: number | null | undefined): string {
  const word = (unit || '').trim();
  const plural = word ? UNIT_PLURALS[word.toLowerCase()] : undefined;
  if (!plural) return word;
  const singular = amount == null || [1, 0.25, 0.5, 0.75].includes(amount);
  return singular ? plural.singular : plural.plural;
}

export function scaleIngredient(
  amount: number | null | undefined,
  unit: string | undefined,
  ingredientName: string | null | undefined,
  rawText: string | null | undefined,
  scale: number
): ScaledIngredientResult {
  const sourceText = typeof rawText === 'string' ? rawText : '';
  const sourceName = typeof ingredientName === 'string' ? ingredientName : '';
  const cleanName = sourceName.trim() ? sourceName : sourceText.trim() ? sourceText : '';
  const hasSourceText = sourceText.trim().length > 0;

  // "q.b." = no quantity: never an invented number
  const isQb = /^q\.?\s*b\.?$/i.test((unit || '').trim());
  if (isQb || amount === null || amount === undefined || isNaN(amount) || amount <= 0) {
    return {
      formattedText: hasSourceText ? sourceText : cleanName,
      scaledAmount: null,
      unit: isQb ? '' : unit || '',
      name: cleanName
    };
  }

  // If the scale is exactly 1, keep the original text, with the unit in the right singular/plural form
  if (scale === 1) {
    const form = unitWordForAmount(unit, amount);
    const trimmedUnit = unit?.trim() ?? '';
    const escapedUnit = trimmedUnit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const originalText = hasSourceText
      ? escapedUnit && form !== trimmedUnit
        ? sourceText.replace(new RegExp(`\\b${escapedUnit}\\w*`, 'i'), form)
        : sourceText
      : [formatAmount(amount), form || trimmedUnit, cleanName].filter(Boolean).join(' ');
    return {
      formattedText: originalText,
      scaledAmount: amount,
      unit: unit || '',
      name: cleanName
    };
  }

  const rawScaled = amount * scale;

  // Whole numbers from 1 up (e.g. 150g * 1.5 = 225g); below 1 keep quarter steps (1/4 * 2 = 1/2, not 1)
  const scaledQty = rawScaled < 1 ? Math.max(0.25, Math.round(rawScaled * 4) / 4) : Math.round(rawScaled);

  // Unit format with smart plural/singular
  let formattedUnit = (unit || '').trim();
  const lowerUnit = formattedUnit.toLowerCase();
  if (UNIT_PLURALS[lowerUnit]) {
    // Singular for 1 and the fractions 1/4, 1/2, 3/4; plural otherwise
    formattedUnit = [1, 0.25, 0.5, 0.75].includes(scaledQty) ? UNIT_PLURALS[lowerUnit].singular : UNIT_PLURALS[lowerUnit].plural;
  }

  // Elegant textual representation (culinary fractions for common values)
  let qtyStr: string;
  if (scaledQty === 0.5) {
    qtyStr = '1/2';
  } else if (scaledQty === 0.25) {
    qtyStr = '1/4';
  } else if (scaledQty === 0.75) {
    qtyStr = '3/4';
  } else if (scaledQty % 1 === 0) {
    qtyStr = scaledQty.toString();
  } else {
    qtyStr = scaledQty.toFixed(1).replace('.0', '');
  }

  const formattedText = formattedUnit
    ? `${qtyStr} ${formattedUnit} ${cleanName}`.trim()
    : `${qtyStr} ${cleanName}`.trim();

  return {
    formattedText,
    scaledAmount: scaledQty,
    unit: formattedUnit,
    name: cleanName
  };
}

/**
 * Removes 'q.b.', 'quanto basta' and similar from ingredient texts for the shopping list,
 * returning the clean name of the food (e.g. "Olio evo", "Sale fino", "Pepe").
 */
export function cleanShoppingIngredientText(text: string | null | undefined, fallbackName?: string): string {
  const fallback = typeof fallbackName === 'string' ? fallbackName : '';
  if (typeof text !== 'string' || !text) return fallback;

  let cleaned = text;

  // Remove parentheses and comments
  cleaned = cleaned.replace(/\s*\([^)]*\)/g, ' ');

  // Split words stuck together by scraping
  cleaned = cleaned.replace(/([a-z]{3,})([A-Z][a-z]+)/g, '$1 $2');
  cleaned = cleaned.replace(/([a-zA-Z]{3,})a\s+(pezzetti|cubetti|fette|fettine|spicchi)\b/gi, '$1 a $2');

  // Removes 'q.b.' / 'quanto basta'
  cleaned = cleaned.replace(/^(?:q\.?\s*b\.?|quanto basta)\s*(?:di\s+|d')?/i, '').trim();
  cleaned = cleaned.replace(/[,;\s]*\(?(?:q\.?\s*b\.?|quanto basta)\)?\s*$/i, '').trim();
  cleaned = cleaned.replace(/,\s*\(?(?:q\.?\s*b\.?|quanto basta)\)?/i, '').trim();

  // Removes broken prefixes from old regexes ('no raso', 'no di', 'no ', 'o di', 'o ')
  cleaned = cleaned.replace(/^(?:no\s+raso\s*(?:di\s+|d')?|no\s+(?:di\s+|d')?|no\s+|o\s+(?:di\s+|d')?|o\s+)/i, '');

  // Removes quantity or recipe-introduction expressions like "abbondante di", "un filo di", "un goccio di"
  cleaned = cleaned.replace(/^(?:abbondante\s*(?:di\s+|d')?|generoso\s*(?:di\s+|d')?|un\s+filo\s*(?:di\s+|d')?|un\s+goccio\s*(?:di\s+|d')?|qualche\s+goccia\s*(?:di\s+|d')?|una\s+presa\s*(?:di\s+|d')?|un\s+pizzico\s*(?:di\s+|d')?)/i, '');

  // Removes leftover kitchen units
  const KITCHEN_REGEX = /^(?:(?:un|uno|una|mezzo|mezza|due|tre|\d+(?:[.,]\d+)?|\d+\/\d+)\s+)?(?:cucchiaini|cucchiaino|cucchiai|cucchiaio|pizzichi|pizzico|spicchi\s*o|spicchi|spicchio|foglioline|fogliolina|foglie|foglia|ciuffi|ciuffo|rametti|rametto|mazzetti|mazzetto|gambi|gambo|bustine|bustina|fili|filo|gocce|goccia|prese|presa|manciate|manciata|tazze|tazza|tazzine|tazzina|bicchieri|bicchiere|cubetti|cubetto)\s*(?:di|d'|del|della|dei|degli|delle|da)?\s*/i;
  cleaned = cleaned.replace(KITCHEN_REGEX, '');
  cleaned = cleaned.replace(/^(?:no\s+raso\s*(?:di\s+|d')?|no\s+(?:di\s+|d')?|no\s+|o\s+(?:di\s+|d')?|o\s+|abbondante\s*(?:di\s+|d')?|generoso\s*(?:di\s+|d')?|un\s+filo\s*(?:di\s+|d')?|un\s+goccio\s*(?:di\s+|d')?)/i, '');

  // Clean up cut adjectives
  cleaned = cleaned.replace(/\b(a cubetti|a fette|a pezzetti|a fettine|a spicchi|tritat[oaei]|sminuzzat[oaei]|grattugiat[oaei]|raso|colmo)\b/gi, ' ');
  cleaned = cleaned.replace(/[,;:\-\.]+/g, ' ').replace(/\s+/g, ' ').trim();
  cleaned = cleaned.replace(/^(?:di|d'|del|della|dei|degli|delle)\s+/i, '');

  if (cleaned.length > 0) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  return cleaned || fallbackName || text;
}

/**
 * Text of a quantity: culinary glyphs for common fractions (0.25 -> "¼"), whole numbers without decimals.
 */
export function formatAmount(amount: number): string {
  if (amount === 0.5) return '½';
  if (amount === 0.25) return '¼';
  if (amount === 0.75) return '¾';
  if (amount === 1.5) return '1 e ½';
  if (amount % 1 === 0) return amount.toString();
  return amount.toFixed(1).replace('.0', '');
}

/** Builds the required display text for older/imported structured rows that only have fields. */
export function ingredientItemText(item: Partial<IngredientItem> | null | undefined): string {
  if (!item || typeof item !== 'object') return '';
  const existingText = typeof item.text === 'string' ? item.text : '';
  if (existingText.trim()) return existingText;

  const name = typeof item.ingredient === 'string' ? item.ingredient.trim() : '';
  if (!name) return '';

  if (typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0) {
    const unit = typeof item.unit === 'string' ? unitWordForAmount(item.unit, item.amount) : '';
    return [formatAmount(item.amount), unit, name].filter(Boolean).join(' ');
  }

  const unit = typeof item.unit === 'string' ? item.unit.trim() : '';
  return /^q\.?\s*b\.?$/i.test(unit) ? `${unit} di ${name}` : name;
}

/**
 * Splits an ingredient's shopping wording into Name (left) and Quantity (right).
 * Examples:
 * - "260 g Carote" -> { displayName: "Carote", displayQuantity: "260 g" }
 * - "1 spicchio e 1/2 Aglio" -> { displayName: "Aglio", displayQuantity: "1 spicchio e ½" }
 * - "Barbabietola cotta", amount: 60, unit: "g" -> { displayName: "Barbabietola cotta", displayQuantity: "60 g" }
 * - "Olio EVO" -> { displayName: "Olio EVO", displayQuantity: "" }
 */
export function splitShoppingItemDisplay(
  ingredientText: string | null | undefined,
  fallbackName?: string,
  amount?: number | null,
  unit?: string
): { displayName: string; displayQuantity: string } {
  const cleanFallback = (fallbackName || '').trim();
  const sourceText = typeof ingredientText === 'string' ? ingredientText : '';
  const rawText = cleanShoppingIngredientText(sourceText, cleanFallback).trim();

  // Exact pattern for real units of measure only (never food words like butter, milk, oil)
  const unitPattern = '(?:g|gr|grammi|grammo|kg|chili|chilo|chilogrammi|ml|millilitri|cl|dl|l|litri|litro|tazzin[oaei]?|tazz[oaei]?|cucchiain[oaei]?|cucchiai[oaei]?|pizzic[oaei]?|spicchi[oaei]?|fogli[oaei]?|fogliolin[oaei]?|rotol[oaei]?|panett[oaei]?|confezion[oaei]?|barattol[oaei]?|vasett[oaei]?|scatolett[oaei]?|lattin[oaei]?|bustin[oaei]?|fett[oaei]?|ciuff[oaei]?|ramett[oaei]?)';

  // 1. If we have a valid numeric amount
  if (amount !== null && amount !== undefined && amount > 0) {
    const qtyStr = formatAmount(amount);

    const unitStr = unitWordForAmount(unit, amount);
    let qtyFull = unitStr ? `${qtyStr} ${unitStr}` : qtyStr;
    if (unitStr === 'spicchio' && amount > 1) {
      qtyFull = amount === 1.5 ? '1 spicchio e ½' : `${qtyStr} spicchi`;
    }

    let nameToUse = cleanFallback;
    if (!nameToUse || nameToUse.toLowerCase() === rawText.toLowerCase()) {
      // Remove ONLY the number and real unit of measure at the start
      const stripRegex = new RegExp(`^(?:\\d+(?:[.,]\\d+)?|\\d+/\\d+|½|¼|¾)\\s*(?:${unitPattern}\\.?\\s*)?(?:di\\s+|d')?\\s*`, 'i');
      nameToUse = rawText.replace(stripRegex, '').trim();
    }

    if (!nameToUse) nameToUse = rawText;
    nameToUse = cleanShoppingIngredientText(nameToUse);
    return {
      displayName: nameToUse.charAt(0).toUpperCase() + nameToUse.slice(1),
      displayQuantity: qtyFull,
    };
  }

  // 2. Parse any leading quantity in the original text
  const leadingQtyRegex = new RegExp(`^((?:\\d+(?:[.,]\\d+)?|\\d+/\\d+|½|¼|¾)\\s*(?:${unitPattern}\\.?\\s*(?:e\\s+(?:½|1/2|\\d+)\\s*)?)?)\\s*(?:di\\s+|d')?\\s*(.+)$`, 'i');
  const match = (sourceText || rawText).trim().match(leadingQtyRegex);
  if (match) {
    let qtyPart = match[1].trim();
    qtyPart = qtyPart.replace(/1\/2/g, '½').replace(/1\/4/g, '¼').replace(/3\/4/g, '¾');
    const namePart = cleanShoppingIngredientText(match[2].trim(), cleanFallback);
    return {
      displayName: namePart.charAt(0).toUpperCase() + namePart.slice(1),
      displayQuantity: qtyPart,
    };
  }

  // 3. "q.b. name" (quanto basta, no quantity): "q.b." on the right, the name on the left
  const qbMatch = (sourceText || rawText).trim().match(/^q\.?\s*b\.?\s+(.+)$/i);
  if (qbMatch) {
    const qbName = cleanShoppingIngredientText(qbMatch[1].trim(), cleanFallback);
    return {
      displayName: qbName.charAt(0).toUpperCase() + qbName.slice(1),
      displayQuantity: 'q.b.',
    };
  }

  // 4. Fallback: name only
  const finalName = cleanShoppingIngredientText(rawText || cleanFallback);
  return {
    displayName: finalName.charAt(0).toUpperCase() + finalName.slice(1),
    displayQuantity: '',
  };
}

// Units recognized in the text: those with plural handled above plus metric units and a few others
const KNOWN_UNITS = new Set([
  ...Object.keys(UNIT_PLURALS),
  'g', 'gr', 'grammi', 'kg', 'ml', 'millilitri', 'cl', 'l', 'litro', 'litri',
  'lattina', 'lattine', 'tazza', 'tazze',
  'barattolo', 'barattoli', 'bottiglia', 'bottiglie', 'confezione', 'confezioni', 'goccia', 'gocce', 'costa', 'coste',
  'pezzo', 'pezzi', 'rametto', 'rametti', 'millilitro',
]);

// Quantity: "7", "1,5", "1/2", "1 1/2", words ("mezzo"/"mezza" = 0.5) and "a-b" ranges.
// A range is worth the AVERAGE of the two ends (e.g. "7-8" = 7.5), as in the recipe data.
const QTY_PATTERN = '(?:mezzo\\b|mezza\\b|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?)';
const QTY_REGEX = new RegExp(`^(${QTY_PATTERN}(?:\\s*-\\s*${QTY_PATTERN})?)(?!\\d|\\/)\\s*(\\S+)?\\s*(.*)$`, 'i');

function parseSingleQuantity(raw: string): number {
  const r = raw.trim().toLowerCase();
  if (r === 'mezzo' || r === 'mezza') return 0.5;
  const mixed = r.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = r.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  return Number(r.replace(',', '.'));
}

export function parseQuantity(raw: string): number {
  const range = raw.match(new RegExp(`^(${QTY_PATTERN})\\s*-\\s*(${QTY_PATTERN})$`, 'i'));
  if (range) return (parseSingleQuantity(range[1]) + parseSingleQuantity(range[2])) / 2;
  return parseSingleQuantity(raw);
}

/**
 * Extracts quantity, unit and name from an ingredient text, e.g. "400 g di ceci" → 400, "g", "ceci".
 * Also handles "Mezzo barattolo X" (0.5), "1 1/2 X" (1.5) and "2-3 bicchieri X" (2.5).
 */
export function parseIngredientText(text: string): { amount: number | null; unit: string; ingredient: string } {
  const trimmed = text.trim();
  const match = trimmed.match(QTY_REGEX);
  if (!match) return { amount: null, unit: '', ingredient: trimmed };

  const amount = parseQuantity(match[1]);
  const amountValue = Number.isFinite(amount) ? amount : null;
  let word = match[2] || '';
  let afterWord = match[3];
  // "1/4 di cucchiaino": the "di" sits between quantity and unit, so the unit is the next word
  if (word.toLowerCase() === 'di') {
    const next = afterWord.match(/^(\S+)?\s*(.*)$/);
    word = next?.[1] || '';
    afterWord = next?.[2] || '';
  }
  const rest = afterWord.replace(/^di\s+|^d['’]/i, '').trim();

  if (KNOWN_UNITS.has(word.toLowerCase().replace(/\.$/, ''))) {
    return { amount: amountValue, unit: word.replace(/\.$/, ''), ingredient: rest || trimmed };
  }
  return { amount: amountValue, unit: '', ingredient: [word, rest].filter(Boolean).join(' ') || trimmed };
}

/**
 * Structured ingredient built from the text alone, with quantity and unit when recognizable
 */
export function ingredientItemFromText(text: string, section = 'Principale'): IngredientItem {
  const parsed = parseIngredientText(text);
  if (parsed.amount === null) return { section, text, amount: null, unit: '', ingredient: text };
  return { section, text, amount: parsed.amount, unit: parsed.unit, ingredient: parsed.ingredient };
}

/**
 * Ingredients ready for scaling. Recipes without structured quantities
 * (e.g. those saved by the AI importer) derive them from the text.
 */
export function getScalableIngredients(recipe: Recipe): IngredientItem[] {
  if (!recipe.detailed_ingredients?.length) {
    return (recipe.ingredients || []).map(text => ingredientItemFromText(text));
  }

  return recipe.detailed_ingredients.filter(item => !!item && typeof item === 'object').map(item => {
    const text = ingredientItemText(item);
    const normalized: IngredientItem = {
      ...item,
      section: typeof item.section === 'string' && item.section.trim() ? item.section : 'Principale',
      text,
      amount: typeof item.amount === 'number' && Number.isFinite(item.amount) ? item.amount : null,
      unit: typeof item.unit === 'string' ? item.unit : '',
      ingredient: typeof item.ingredient === 'string' && item.ingredient.trim() ? item.ingredient : text,
    };
    if (normalized.amount !== null) return normalized;
    const parsed = ingredientItemFromText(text || normalized.ingredient, normalized.section);
    return parsed.amount === null ? normalized : { ...normalized, amount: parsed.amount, unit: parsed.unit, ingredient: parsed.ingredient };
  });
}

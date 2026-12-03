import type { Season } from '../types/recipe';

export const ALL_SEASONS: Season[] = ['inverno', 'primavera', 'estate', 'autunno'];

const KNOWN_DOMAINS: [RegExp, string][] = [
  [/giallozafferano\./i, 'Giallo Zafferano'],
  [/instagram\.com/i, 'Instagram'],
  [/(?:facebook\.com|fb\.watch|fb\.com)/i, 'Facebook'],
  [/(?:youtube\.com|youtu\.be)/i, 'YouTube'],
  [/tiktok\.com/i, 'TikTok'],
  [/pinterest\./i, 'Pinterest'],
  [/cucchiaio\.it/i, "Il Cucchiaio d'Argento"],
  [/fattoincasadabenedetta\.it/i, 'Fatto in casa da Benedetta'],
  [/misya\.info/i, 'Misya'],
  [/vegancucinafelice\.it/i, 'Vegan Cucina Felice'],
  [/casapappagallo\.it/i, 'Casa Pappagallo'],
];

/**
 * Infers a human-readable source name from a recipe URL.
 * Returns `'Green Whisker'` when no URL is provided or it cannot be parsed.
 */
export function inferSourceFromUrl(url?: string | null): string {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  if (!trimmed) return 'Green Whisker';

  for (const [pattern, label] of KNOWN_DOMAINS) {
    if (pattern.test(trimmed)) return label;
  }

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./i, '');
    if (!host) return 'Green Whisker';
    return host.charAt(0).toUpperCase() + host.slice(1);
  } catch {
    return 'Green Whisker';
  }
}

const SEASON_RULES: { pattern: RegExp; seasons: Season[] }[] = [
  {
    pattern: /\b(zucca|castagne|marroni|funghi|porcini|tartufo|melograno|cachi|pere)\b/i,
    seasons: ['autunno', 'inverno'],
  },
  {
    pattern: /\b(carciofi|cavolo|cavolfiore|cavoletti|verza|broccol[io]|finocchi|porri|radicchio|topinambur|polenta|vellutata|zuppa|minestrone|brodo|arance|mandarini|limoni)\b/i,
    seasons: ['inverno', 'autunno'],
  },
  {
    pattern: /\b(asparagi|piselli|fave|agretti|fiori di zucca|fragole|ciliegie|nespole|primavera)\b/i,
    seasons: ['primavera'],
  },
  {
    pattern: /\b(zucchine|melanzane|peperoni|pomodori|pachino|datterini|fagiolini|cetrioli|anguria|cocomero|melone|pesche|albicocche|fichi|basilico|caprese|gazpacho|insalata fredda|pasta fredda|riso freddo|estiv[ao]|gelato|sorbetto)\b/i,
    seasons: ['estate'],
  },
];

/**
 * Infers seasonality from a recipe title.
 * Falls back to all 4 seasons when no seasonal keyword is matched.
 */
export function inferSeasonsFromTitle(title?: string | null): Season[] {
  const text = typeof title === 'string' ? title.trim() : '';
  if (!text) return [...ALL_SEASONS];

  const matched = new Set<Season>();
  for (const rule of SEASON_RULES) {
    if (rule.pattern.test(text)) {
      for (const s of rule.seasons) matched.add(s);
    }
  }

  return matched.size > 0 ? ALL_SEASONS.filter((s) => matched.has(s)) : [...ALL_SEASONS];
}

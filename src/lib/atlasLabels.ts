// Short Italian labels for the Atlas panels.

import { AtlasLiveAsset } from '../types/atlas';

const CATEGORY_LABELS: Record<string, string> = {
    COUNTRY: 'Mercati del paese',
    INDICES: 'Indice',
    STOCKS: 'Azione',
    FOREX: 'Forex',
    BONDS: 'Titolo di Stato',
    COMMODITIES: 'Materia prima',
    CRYPTO: 'Crypto',
    ETF: 'ETF'
};

export const categoryLabel = (category: string) => CATEGORY_LABELS[category] ?? category;

/** "Ferrari N.V. • Lusso & Auto" gives the company and its sector */
export function assetNameParts(asset: Pick<AtlasLiveAsset, 'name' | 'category' | 'symbol'>): {
    title: string;
    detail: string;
} {
    const [title, sector] = asset.name.split(' • ');
    const clean = asset.category === 'INDICES' ? title.replace(/\s*\([^)]*\)\s*$/, '') : title;
    return { title: clean.trim() || asset.symbol, detail: sector?.trim() || categoryLabel(asset.category) };
}

/** "BCE (Banca Centrale Europea)" gives "BCE"; null when there is no short name */
export function centralBankShortName(name: string): string | null {
    if (/\bBCE\b|\bECB\b/.test(name)) return 'BCE';
    if (/federal reserve/i.test(name)) return 'Fed';
    const before = name.split('(')[0].trim();
    const inside = name.match(/\(([^)]+)\)/)?.[1]?.trim() ?? '';
    return [before, inside].find((part) => part && part.length <= 7 && !part.includes(' ')) ?? null;
}

const SENTIMENT_LABELS: Record<string, string> = {
    BULLISH: 'Rialzista',
    BEARISH: 'Ribassista'
};

export const sentimentLabel = (sentiment: string) => SENTIMENT_LABELS[sentiment] ?? 'Volatile';
export const sentimentTone = (sentiment: string) =>
    sentiment === 'BULLISH' ? 'teal' : sentiment === 'BEARISH' ? 'rose' : 'amber';

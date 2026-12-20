// ============================================================================
// TRADYX COUNTRY NEWS & GEMINI 2.5 FLASH IMPACT CLIENT
// (src/lib/api-clients/newsClient.ts)
// Stack: NewsData.io -> Marketaux -> GNews -> Real Local Financial RSS Feeds
// (guaranteed 20+ real headlines/country) + Gemini 2.5 Flash batch AI analysis.
// Reads API keys exclusively from process.env on the server.
// ============================================================================

import { GoogleGenAI } from '@google/genai';
import { NormalizedCountryNewsItem } from './types';
import { normalizeCountryCodes } from './symbolMapper';

interface RawHeadline {
    title: string;
    source: string;
    url: string;
    publishedAt: string;
    provider: 'newsdata' | 'marketaux' | 'gnews' | 'rss';
}

interface CountryRssProfile {
    countryName: string;
    defaultTickers: string[];
    feeds: Array<{ source: string; url: string }>;
}

const COUNTRY_RSS_FEEDS: Record<string, CountryRssProfile> = {
    IT: {
        countryName: 'Italy',
        defaultTickers: ['FTSEMIB', 'UCG.MI', 'ISP.MI', 'BTP 10Y', 'EUR/USD'],
        feeds: [
            { source: 'ANSA Economia', url: 'https://www.ansa.it/sito/notizie/economia/economia_rss.xml' },
            { source: 'Il Sole 24 Ore', url: 'https://www.ilsole24ore.com/rss/finanza.xml' },
            { source: 'Il Sole 24 Ore Economia', url: 'https://www.ilsole24ore.com/rss/economia.xml' },
            { source: 'Investing.com IT', url: 'https://it.investing.com/rss/news.rss' }
        ]
    },
    US: {
        countryName: 'United States',
        defaultTickers: ['SPX', 'NDX', 'NVDA', 'AAPL', 'US10Y', 'DXY'],
        feeds: [
            { source: 'CNBC Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258' },
            { source: 'CNBC Finance', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664' },
            { source: 'MarketWatch Top Stories', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
            { source: 'Yahoo Finance', url: 'https://finance.yahoo.com/news/rssindex' }
        ]
    },
    DE: {
        countryName: 'Germany',
        defaultTickers: ['DAX', 'SAP.DE', 'SIE.DE', 'BUND 10Y', 'EUR/USD'],
        feeds: [
            { source: 'Handelsblatt Finanzen', url: 'https://www.handelsblatt.com/contentexport/feed/finanzen' },
            { source: 'FAZ Finanzen', url: 'https://www.faz.net/rss/aktuell/finanzen/' },
            { source: 'DW Business', url: 'https://rss.dw.com/xml/rss-en-bus' }
        ]
    },
    GB: {
        countryName: 'United Kingdom',
        defaultTickers: ['FTSE100', 'SHEL.L', 'HSBA.L', 'GBP/USD'],
        feeds: [
            { source: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
            { source: 'Sky News Business', url: 'https://feeds.skynews.com/feeds/rss/business.xml' },
            { source: 'Financial Times Markets', url: 'https://www.ft.com/markets?format=rss' }
        ]
    },
    FR: {
        countryName: 'France',
        defaultTickers: ['CAC40', 'MC.PA', 'TTE.PA', 'EUR/USD'],
        feeds: [
            { source: 'Les Echos Finance', url: 'https://syndication.lesechos.fr/rss/rss_finance_marches.xml' },
            { source: 'Le Figaro Economie', url: 'https://www.lefigaro.fr/rss/figaro_economie.xml' },
            { source: 'France24 Business', url: 'https://www.france24.com/en/business/rss' }
        ]
    },
    JP: {
        countryName: 'Japan',
        defaultTickers: ['N225', '7203.T', '6758.T', 'USD/JPY'],
        feeds: [
            { source: 'Japan Times Business', url: 'https://www.japantimes.co.jp/business/feed/' },
            { source: 'NHK World Business', url: 'https://www3.nhk.or.jp/rss/news/cat5.xml' },
            { source: 'CNBC Asia Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19832390' }
        ]
    },
    CH: {
        countryName: 'Switzerland',
        defaultTickers: ['SMI', 'NESN.SW', 'NOVN.SW', 'USD/CHF'],
        feeds: [
            { source: 'Swissinfo Business', url: 'https://www.swissinfo.ch/eng/business/rss' },
            { source: 'CNBC Europe Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19794221' }
        ]
    },
    ES: {
        countryName: 'Spain',
        defaultTickers: ['IBEX35', 'SAN.MC', 'ITX.MC', 'EUR/USD'],
        feeds: [
            { source: 'Cinco Días', url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/cincodias.elpais.com/portada' },
            { source: 'Expansión Mercados', url: 'https://e00-expansion.uecdn.es/rss/mercados.xml' }
        ]
    },
    CN: {
        countryName: 'China',
        defaultTickers: ['HSI', 'BABA', '0700.HK', 'USD/CNH'],
        feeds: [
            { source: 'SCMP Business', url: 'https://www.scmp.com/rss/92/feed' },
            { source: 'CNBC Asia Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19832390' }
        ]
    }
};

const GLOBAL_FINANCE_RSS_FALLBACKS: Array<{ source: string; url: string }> = [
    { source: 'CNBC World Economy', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362' },
    { source: 'CNBC Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258' },
    { source: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
    { source: 'Yahoo Finance', url: 'https://finance.yahoo.com/news/rssindex' },
    { source: 'MarketWatch Markets', url: 'https://feeds.content.dowjones.io/public/rss/mw_marketpulse' }
];

function decodeXmlEntities(input: string): string {
    return input
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function isSafeUrl(url: string): boolean {
    const t = (url || '').trim();
    return /^https?:\/\//i.test(t) && !t.includes('news.google.com');
}

async function fetchTextWithTimeout(url: string, timeoutMs = 3800): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: {
                Accept: 'application/rss+xml, application/xml, text/xml, application/json',
                'User-Agent': 'Tradyx-NewsAggregator/2.4'
            }
        });
        if (!res.ok) return null;
        return await res.text();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<any | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { Accept: 'application/json' }
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function parseRssItems(xml: string, sourceName: string): RawHeadline[] {
    const items: RawHeadline[] = [];
    const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null) {
        const block = match[1];
        const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
        const linkMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
        const pubMatch = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);

        const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
        const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
        if (!title || title.length < 10 || !isSafeUrl(link)) continue;

        let publishedAt = new Date().toISOString();
        if (pubMatch) {
            const parsedDate = Date.parse(decodeXmlEntities(pubMatch[1]));
            if (Number.isFinite(parsedDate)) {
                publishedAt = new Date(parsedDate).toISOString();
            }
        }

        items.push({
            title,
            source: sourceName,
            url: link,
            publishedAt,
            provider: 'rss'
        });
        if (items.length >= 12) break;
    }
    return items;
}

export async function fetchLocalRssHeadlines(
    iso2: string,
    targetCount = 24
): Promise<RawHeadline[]> {
    const profile = COUNTRY_RSS_FEEDS[iso2.toUpperCase()];
    const feedList = profile
        ? [...profile.feeds, ...GLOBAL_FINANCE_RSS_FALLBACKS.slice(0, 2)]
        : GLOBAL_FINANCE_RSS_FALLBACKS;

    const results = await Promise.all(
        feedList.map(async (f) => {
            const xml = await fetchTextWithTimeout(f.url, 3800);
            if (!xml) return [];
            return parseRssItems(xml, f.source);
        })
    );

    const flat = results.flat();
    const seen = new Set<string>();
    const unique: RawHeadline[] = [];
    for (const h of flat) {
        const k = h.title.toLowerCase().slice(0, 68);
        if (seen.has(k)) continue;
        seen.add(k);
        unique.push(h);
        if (unique.length >= targetCount) break;
    }
    return unique;
}

function heuristicImpact(
    title: string,
    defaultTickers: string[],
    countryName: string
): Pick<
    NormalizedCountryNewsItem,
    'sentiment' | 'impact_summary' | 'affected_markets' | 'transmissionMechanism' | 'horizon'
> {
    const lower = title.toLowerCase();
    const t0 = defaultTickers[0] || 'SPX';
    const t1 = defaultTickers[1] || 'EUR/USD';
    const t2 = defaultTickers[2] || 'XAU/USD';

    if (/(rate|ecb|fed|boj|boe|inflation|cpi|tassi|inflazione|yield|bond|btp|bund)/.test(lower)) {
        const hawkish = /(hike|rise|high|hot|sticky|aumento|rialzo|sale|above)/.test(lower);
        return {
            sentiment: hawkish ? 'VOLATILITÀ' : 'BULLISH',
            impact_summary: hawkish
                ? `Pressione sui tassi in ${countryName}: rialzo rendimenti sovrani e ri-prezzamento dei multipli su ${t0}.`
                : `Allentamento delle pressioni sui prezzi in ${countryName}: respiro sui rendimenti e flussi positivi su ${t0} e ${t1}.`,
            affected_markets: defaultTickers.slice(0, 4),
            transmissionMechanism: `Politica monetaria -> curva rendimenti -> costo del capitale su ${t0}`,
            horizon: 'Multi-day'
        };
    }

    if (/(drop|fall|slump|crisis|tariff|deficit|cut|recession|calo|crollo|rischio|loss|sell)/.test(lower)) {
        return {
            sentiment: 'BEARISH',
            impact_summary: `Aumento del premio al rischio su ${countryName}: pressione ribassista sui ciclici di ${t0} e rotazione difensiva.`,
            affected_markets: [t0, t1, t2],
            transmissionMechanism: `Shock crescita/margini -> de-risking istituzionale -> pressione su ${t0}`,
            horizon: 'Multi-day'
        };
    }

    if (/(rally|surge|record|profit|beat|growth|ai|deal|merger|upgrade|utili|crescita|rialzo)/.test(lower)) {
        return {
            sentiment: 'BULLISH',
            impact_summary: `Catalizzatore positivo su utili e flussi in ${countryName}: supporto diretto a ${t0} e ai leader domestici.`,
            affected_markets: [t0, t1, t2],
            transmissionMechanism: `Revisione al rialzo utili/EPS -> afflussi equity su ${t0}`,
            horizon: 'Intraday'
        };
    }

    return {
        sentiment: 'NEUTRAL',
        impact_summary: `Ricalibrazione dei flussi istituzionali su ${countryName}: monitorare la volatilità intraday tra ${t0} e ${t1}.`,
        affected_markets: [t0, t1],
        transmissionMechanism: `Flussi di portafoglio cross-asset -> dispersione su ${t0}`,
        horizon: 'Intraday'
    };
}

async function enrichHeadlinesWithGemini(
    headlines: RawHeadline[],
    countryName: string,
    iso2: string,
    defaultTickers: string[]
): Promise<{
    enriched: Map<
        number,
        {
            sentiment: NormalizedCountryNewsItem['sentiment'];
            impact_summary: string;
            affected_markets: string[];
            transmissionMechanism?: string;
            horizon?: 'Intraday' | 'Multi-day';
        }
    >;
    aiEnriched: boolean;
}> {
    const map = new Map<
        number,
        {
            sentiment: NormalizedCountryNewsItem['sentiment'];
            impact_summary: string;
            affected_markets: string[];
            transmissionMechanism?: string;
            horizon?: 'Intraday' | 'Multi-day';
        }
    >();

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey || apiKey === 'your_google_gemini_api_key' || headlines.length === 0) {
        return { enriched: map, aiEnriched: false };
    }

    try {
        const ai = new GoogleGenAI({ apiKey });
        const batch = headlines.slice(0, 16);
        const prompt = `Sei un analista macro quantitativo istituzionale (Alice & Corrado AI di Tradyx).
Paese analizzato: ${countryName} (${iso2}). Benchmark principali: ${defaultTickers.join(', ')}.

Analizza in batch le seguenti notizie finanziarie reali e rispondi ESCLUSIVAMENTE con un JSON valido:
{
  "analyses": [
    {
      "index": 0,
      "sentiment": "BULLISH" | "BEARISH" | "NEUTRAL" | "VOLATILITÀ",
      "impact_summary": "1 frase concisa e causale in italiano sull'impatto sui prezzi (no frasi generiche)",
      "affected_markets": ["TICKER1", "TICKER2"],
      "transmissionMechanism": "Evento -> Canale -> Asset",
      "horizon": "Intraday" | "Multi-day"
    }
  ]
}

NOTIZIE:
${batch.map((h, idx) => `[${idx}] (${h.source}) ${h.title}`).join('\n')}`;

        const response = await Promise.race([
            ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: {
                    temperature: 0.25,
                    responseMimeType: 'application/json'
                }
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500))
        ]);

        const text = response?.text;
        if (!text) return { enriched: map, aiEnriched: false };

        const parsed = JSON.parse(text) as { analyses?: Array<any> };
        if (!Array.isArray(parsed?.analyses)) return { enriched: map, aiEnriched: false };

        for (const row of parsed.analyses) {
            const idx = Number(row?.index);
            if (!Number.isInteger(idx) || idx < 0 || idx >= batch.length) continue;
            const rawSent = String(row?.sentiment || 'NEUTRAL').toUpperCase();
            const sentiment: NormalizedCountryNewsItem['sentiment'] =
                rawSent === 'BULLISH' || rawSent === 'BEARISH' || rawSent === 'VOLATILITÀ'
                    ? (rawSent as NormalizedCountryNewsItem['sentiment'])
                    : 'NEUTRAL';
            const tickers = Array.isArray(row?.affected_markets)
                ? row.affected_markets
                      .map((t: unknown) => String(t).trim().toUpperCase())
                      .filter(Boolean)
                      .slice(0, 4)
                : defaultTickers.slice(0, 3);

            map.set(idx, {
                sentiment,
                impact_summary: String(row?.impact_summary || '').trim(),
                affected_markets: tickers.length > 0 ? tickers : defaultTickers.slice(0, 3),
                transmissionMechanism: row?.transmissionMechanism
                    ? String(row.transmissionMechanism).trim()
                    : undefined,
                horizon: row?.horizon === 'Multi-day' ? 'Multi-day' : 'Intraday'
            });
        }

        return { enriched: map, aiEnriched: map.size > 0 };
    } catch {
        return { enriched: map, aiEnriched: false };
    }
}

export async function fetchCountryNewsWithImpact(rawCountryCode: string): Promise<{
    countryCode: string;
    iso2: string;
    items: NormalizedCountryNewsItem[];
    providersUsed: string[];
    aiEnriched: boolean;
    cachedAt: string;
}> {
    const { iso2 } = normalizeCountryCodes(rawCountryCode);
    const profile = COUNTRY_RSS_FEEDS[iso2] || {
        countryName: iso2,
        defaultTickers: ['SPX', 'EUR/USD', 'XAU/USD', 'BTC/USD'],
        feeds: GLOBAL_FINANCE_RSS_FALLBACKS
    };

    const headlines: RawHeadline[] = [];
    const providersUsed: string[] = [];

    const newsDataKey = (process.env.NEWSDATA_API_KEY || '').trim();
    const marketauxKey = (process.env.MARKETAUX_API_KEY || '').trim();
    const gnewsKey = (process.env.GNEWS_API_KEY || '').trim();

    // 1. NewsData.io
    if (newsDataKey && newsDataKey !== 'your_newsdata_api_key') {
        const url = `https://newsdata.io/api/1/news?apikey=${encodeURIComponent(
            newsDataKey
        )}&country=${encodeURIComponent(iso2.toLowerCase())}&category=business`;
        const json = await fetchJsonWithTimeout(url, 3800);
        if (Array.isArray(json?.results)) {
            let added = 0;
            for (const a of json.results.slice(0, 12)) {
                if (!a?.title || !isSafeUrl(a?.link)) continue;
                headlines.push({
                    title: String(a.title).trim(),
                    source: String(a.source_id || 'NewsData.io'),
                    url: String(a.link),
                    publishedAt: a.pubDate ? new Date(a.pubDate).toISOString() : new Date().toISOString(),
                    provider: 'newsdata'
                });
                added += 1;
            }
            if (added > 0) providersUsed.push('newsdata');
        }
    }

    // 2. Marketaux
    if (headlines.length < 18 && marketauxKey && marketauxKey !== 'your_marketaux_api_key') {
        const url = `https://api.marketaux.com/v1/news/all?countries=${encodeURIComponent(
            iso2.toLowerCase()
        )}&filter_entities=true&limit=12&api_token=${encodeURIComponent(marketauxKey)}`;
        const json = await fetchJsonWithTimeout(url, 3800);
        if (Array.isArray(json?.data)) {
            let added = 0;
            for (const a of json.data) {
                if (!a?.title || !isSafeUrl(a?.url)) continue;
                headlines.push({
                    title: String(a.title).trim(),
                    source: String(a.source || 'Marketaux'),
                    url: String(a.url),
                    publishedAt: a.published_at
                        ? new Date(a.published_at).toISOString()
                        : new Date().toISOString(),
                    provider: 'marketaux'
                });
                added += 1;
            }
            if (added > 0) providersUsed.push('marketaux');
        }
    }

    // 3. GNews
    if (headlines.length < 18 && gnewsKey && gnewsKey !== 'your_gnews_api_key') {
        const q = `${profile.countryName} economy finance markets`;
        const url = `https://gnews.io/api/v4/search?q=${encodeURIComponent(
            q
        )}&topic=business&max=10&token=${encodeURIComponent(gnewsKey)}`;
        const json = await fetchJsonWithTimeout(url, 3800);
        if (Array.isArray(json?.articles)) {
            let added = 0;
            for (const a of json.articles) {
                if (!a?.title || !isSafeUrl(a?.url)) continue;
                headlines.push({
                    title: String(a.title).trim(),
                    source: String(a.source?.name || 'GNews'),
                    url: String(a.url),
                    publishedAt: a.publishedAt
                        ? new Date(a.publishedAt).toISOString()
                        : new Date().toISOString(),
                    provider: 'gnews'
                });
                added += 1;
            }
            if (added > 0) providersUsed.push('gnews');
        }
    }

    // 4. Guaranteed free local financial RSS feeds fallback (fills up to 24 real local articles!)
    if (headlines.length < 22) {
        const rssHeadlines = await fetchLocalRssHeadlines(iso2, 26);
        if (rssHeadlines.length > 0) {
            headlines.push(...rssHeadlines);
            providersUsed.push('rss');
        }
    }

    // Deduplicate by title prefix
    const seen = new Set<string>();
    const deduped = headlines.filter((h) => {
        const k = h.title.toLowerCase().slice(0, 68);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    }).slice(0, 24);

    // 5. Batch Gemini 2.5 Flash enrichment
    const { enriched, aiEnriched } = await enrichHeadlinesWithGemini(
        deduped,
        profile.countryName,
        iso2,
        profile.defaultTickers
    );

    const items: NormalizedCountryNewsItem[] = deduped.map((h, idx) => {
        const ai = enriched.get(idx);
        const fallback = heuristicImpact(h.title, profile.defaultTickers, profile.countryName);
        return {
            id: `${iso2.toLowerCase()}-${idx}-${Date.parse(h.publishedAt) || Date.now()}`,
            title: h.title,
            source: h.source,
            url: h.url,
            publishedAt: h.publishedAt,
            provider: h.provider,
            sentiment: ai?.sentiment || fallback.sentiment,
            impact_summary: ai?.impact_summary || fallback.impact_summary,
            affected_markets:
                ai?.affected_markets && ai.affected_markets.length > 0
                    ? ai.affected_markets
                    : fallback.affected_markets,
            transmissionMechanism: ai?.transmissionMechanism || fallback.transmissionMechanism,
            horizon: ai?.horizon || fallback.horizon
        };
    });

    return {
        countryCode: rawCountryCode.toUpperCase(),
        iso2,
        items,
        providersUsed,
        aiEnriched,
        cachedAt: new Date().toISOString()
    };
}

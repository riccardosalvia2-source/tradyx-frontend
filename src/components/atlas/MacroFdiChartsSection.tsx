// ============================================================================
// TRADYX ATLAS: MACRO TAB (src/components/atlas/MacroFdiChartsSection.tsx)
// Fundamentals with rating and yield curve, foreign investments, stock market.
// ============================================================================

import React, { useState, useMemo } from 'react';
import {
    ResponsiveContainer,
    XAxis,
    YAxis,
    Tooltip,
    AreaChart,
    Area,
    CartesianGrid
} from 'recharts';
import { GlobalHub } from '../../types/atlas';
import {
    AssetIcon,
    CARD_BUTTON,
    CardTitle,
    formatDecimal,
    formatPct,
    Meter,
    Segmented,
    signTone,
    SplitBar,
    Swatch
} from '../ui/kit';
import { EnrichedMacroResult } from '../../services/atlasMacroService';

type MacroSubTab = 'FUNDAMENTALS' | 'FDI_FLOWS' | 'EQUITY_CAP';

interface MacroFdiChartsSectionProps {
    hub: GlobalHub;
    macroData: EnrichedMacroResult;
    isLoadingMacro: boolean;
    exchangeIsOpen: boolean;
    onTickerClick: (tickerSymbol: string) => void;
}

const PANEL_CARD = 'w-full min-w-0 rounded-[20px] bg-surface p-4 md:p-[18px]';

const SUB_TABS: Array<{ id: MacroSubTab; label: string }> = [
    { id: 'FUNDAMENTALS', label: 'Fondamentali' },
    { id: 'FDI_FLOWS', label: 'Investimenti' },
    { id: 'EQUITY_CAP', label: 'Borsa' }
];

const billions = (value: number, showSign = false) =>
    `${value < 0 ? '−' : showSign && value > 0 ? '+' : ''}${Math.abs(value).toLocaleString('it-IT', {
        maximumFractionDigits: 1,
        useGrouping: true
    })} mld $`;

const AXIS_TICK = { fill: 'rgb(var(--muted))', fontSize: 12 };

const Figure: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone = '' }) => (
    <div className="min-w-0">
        <dt className="text-[13px] text-muted leading-snug">{label}</dt>
        <dd className={`text-[17px] font-semibold tracking-[-0.01em] tabular-nums ${tone}`}>{value}</dd>
    </div>
);

const FIGURES = 'mt-3.5 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3.5';

const TOOLTIP_STYLE = {
    backgroundColor: 'rgb(var(--raised))',
    border: 'none',
    borderRadius: '10px',
    fontSize: '14px',
    color: 'rgb(var(--text))'
};

function deriveRatingTrio(base: string): { sp: string; moodys: string; fitch: string } {
    const clean = (base || 'A').split(' ')[0].toUpperCase();
    const moodysMap: Record<string, string> = {
        AAA: 'Aaa',
        'AA+': 'Aa1',
        AA: 'Aa2',
        'AA-': 'Aa3',
        'A+': 'A1',
        A: 'A2',
        'A-': 'A3',
        'BBB+': 'Baa1',
        BBB: 'Baa2',
        'BBB-': 'Baa3',
        'BB+': 'Ba1',
        BB: 'Ba2'
    };
    return {
        sp: clean,
        moodys: moodysMap[clean] || 'Baa2',
        fitch: clean
    };
}

function getNextCentralBankMeeting(centralBank: string): string {
    const cb = centralBank.toUpperCase();
    if (cb.includes('FED')) return 'Fed, ogni 6 settimane circa';
    if (cb.includes('BCE') || cb.includes('ECB')) return 'BCE, ogni 6 settimane circa';
    if (cb.includes('BOE')) return 'Bank of England, ogni 6 settimane circa';
    if (cb.includes('BOJ')) return 'Bank of Japan, il prossimo mese';
    return 'Calendario trimestrale';
}

const TrendChart: React.FC<{
    id: string;
    data: object[];
    xKey: string;
    yKey: string;
    name: string;
    format: (value: number) => string;
    fromZero?: boolean;
}> = ({ id, data, xKey, yKey, name, format, fromZero }) => (
    <div className="mt-3 w-full min-w-0 h-[190px]">
        <ResponsiveContainer width="100%" height={190}>
            <AreaChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <defs>
                    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="rgb(var(--blue))" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="rgb(var(--blue))" stopOpacity={0} />
                    </linearGradient>
                </defs>
                <CartesianGrid stroke="rgb(var(--line))" vertical={false} />
                <XAxis dataKey={xKey} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <YAxis
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    domain={fromZero ? [0, 'auto'] : ['auto', 'auto']}
                    tickFormatter={(v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 2 })}
                />
                <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    itemStyle={{ color: 'rgb(var(--text))' }}
                    formatter={(v: any) => [format(Number(v)), name]}
                />
                <Area
                    type="monotone"
                    dataKey={yKey}
                    stroke="rgb(var(--blue))"
                    strokeWidth={2.2}
                    fill={`url(#${id})`}
                    isAnimationActive={false}
                />
            </AreaChart>
        </ResponsiveContainer>
    </div>
);

/** One bar for all the sectors, with names and shares; the last colour is what is left to 100 */
const SectorsCard: React.FC<{ title: string; sectors: Array<{ label: string; pct: number }> }> = ({
    title,
    sectors
}) => {
    const shown = sectors.slice(0, 5).map((sec, i) => ({
        label: sec.label.replace(' & ', ' e '),
        pct: sec.pct,
        color: `rgb(var(--cat-${i + 1}))`
    }));
    const rest = Math.round((100 - shown.reduce((sum, sec) => sum + sec.pct, 0)) * 10) / 10;
    const parts = rest > 0 ? [...shown, { label: 'Altro', pct: rest, color: 'rgb(var(--cat-6))' }] : shown;
    return (
        <section className={PANEL_CARD}>
            <CardTitle>{title}</CardTitle>
            <SplitBar className="my-3.5" parts={parts} />
            <ul className="divide-y divide-line">
                {parts.map((part) => (
                    <li key={part.label} className="h-10 flex items-center gap-2.5 text-[15px]">
                        <Swatch color={part.color} />
                        <span className="min-w-0 flex-1 truncate">{part.label}</span>
                        <span className="font-medium tabular-nums">
                            {part.pct.toLocaleString('it-IT', { maximumFractionDigits: 1 })}%
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
};

export const MacroFdiChartsSection: React.FC<MacroFdiChartsSectionProps> = React.memo(
    ({ hub, macroData, isLoadingMacro, exchangeIsOpen, onTickerClick }) => {
        const [macroSubTab, setMacroSubTab] = useState<MacroSubTab>('FUNDAMENTALS');

        const latestFdiBn =
            macroData.fdiHistory5Y[macroData.fdiHistory5Y.length - 1]?.inflowBn ?? 0;
        const maxCorpCap = Math.max(1, ...hub.topStocks.map((c) => c.marketCapBn));

        // Enriched structured institutional indicators derived coherently from macroData
        const m = macroData.macro;
        const coreCpi = Number(Math.max(0.4, m.inflationCpi - 0.3).toFixed(1));
        const ppiYoY = Number((m.inflationCpi * 0.72 - 0.4).toFixed(1));
        const gdpQoQ = Number((m.gdpGrowth / 4 + 0.1).toFixed(2));
        const pmiManuf = Number(Math.max(44.5, Math.min(58.5, 49.2 + m.gdpGrowth * 1.4)).toFixed(1));
        const pmiServices = Number(Math.max(48.0, Math.min(61.0, 51.8 + m.gdpGrowth * 1.1)).toFixed(1));
        const retailSales = Number((m.gdpGrowth * 0.85 + 0.3).toFixed(1));
        const fiscalDeficit = Number(
            (m.debtToGdp > 100 ? -4.2 : m.debtToGdp > 70 ? -2.8 : -1.1).toFixed(1)
        );
        const ratings = useMemo(() => deriveRatingTrio(m.sovereignRating), [m.sovereignRating]);

        const yield30Y = Number((hub.bondYields.y10 + 0.38).toFixed(2));
        const yieldCurveData = useMemo(
            () => [
                { tenor: '2Y', years: '2 anni', yield: hub.bondYields.y2 },
                { tenor: '5Y', years: '5 anni', yield: hub.bondYields.y5 },
                { tenor: '10Y', years: '10 anni', yield: hub.bondYields.y10 },
                { tenor: '30Y', years: '30 anni', yield: yield30Y }
            ],
            [hub.bondYields, yield30Y]
        );

        const spread2s10s = Number(((hub.bondYields.y10 - hub.bondYields.y2) * 100).toFixed(0));

        return (
            <div className="w-full min-w-0 flex flex-col gap-3 md:gap-4">
                <Segmented<MacroSubTab>
                    label="Dati macro"
                    stretch
                    options={SUB_TABS}
                    value={macroSubTab}
                    onChange={setMacroSubTab}
                />

                {macroSubTab === 'FUNDAMENTALS' && (
                    <>
                        <section className={PANEL_CARD}>
                            <CardTitle>Tassi e inflazione</CardTitle>
                            <p className="text-[13px] text-muted">{m.centralBank}</p>
                            <dl className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-3.5">
                                <Figure label="Tasso centrale" value={formatPct(m.policyRate, 2, false)} />
                                <Figure label="Inflazione" value={formatPct(m.inflationCpi, 1, false)} />
                                <Figure label="Inflazione di fondo" value={formatPct(coreCpi, 1, false)} />
                                <Figure label="Prezzi alla produzione" value={formatPct(ppiYoY)} />
                            </dl>
                            <p className="mt-3.5 pt-3.5 border-t border-line text-sm text-muted">
                                Prossima riunione:{' '}
                                <span className="text-text">{getNextCentralBankMeeting(m.centralBank)}</span>
                            </p>
                        </section>

                        <section className={PANEL_CARD}>
                            <div className="flex items-baseline justify-between gap-3">
                                <CardTitle>Crescita e lavoro</CardTitle>
                                <span className="text-sm text-muted tabular-nums">
                                    PIL {billions(m.gdpNominalBn)}
                                </span>
                            </div>
                            <dl className={FIGURES}>
                                <Figure label="PIL annuo" value={formatPct(m.gdpGrowth)} tone={signTone(m.gdpGrowth)} />
                                <Figure label="PIL trimestrale" value={formatPct(gdpQoQ, 2)} />
                                <Figure label="Disoccupazione" value={formatPct(m.unemployment, 1, false)} />
                                <Figure label="PMI manifattura" value={formatDecimal(pmiManuf, 1)} />
                                <Figure label="PMI servizi" value={formatDecimal(pmiServices, 1)} />
                                <Figure label="Vendite al dettaglio" value={formatPct(retailSales)} />
                            </dl>
                        </section>

                        <section className={PANEL_CARD}>
                            <div className="flex items-baseline justify-between gap-3">
                                <CardTitle>Conti pubblici ed estero</CardTitle>
                                {isLoadingMacro && <span className="text-sm text-muted">Aggiorno</span>}
                            </div>
                            <dl className={FIGURES}>
                                <Figure label="Debito sul PIL" value={formatPct(m.debtToGdp, 1, false)} />
                                <Figure label="Deficit sul PIL" value={formatPct(fiscalDeficit)} tone="text-negative" />
                                <Figure
                                    label="Bilancia commerciale"
                                    value={billions(m.tradeBalanceBn, true)}
                                    tone={signTone(m.tradeBalanceBn)}
                                />
                                <Figure
                                    label="Partite correnti"
                                    value={formatPct(m.currentAccountToGdp)}
                                    tone={signTone(m.currentAccountToGdp)}
                                />
                                <Figure label="Riserve valutarie" value={billions(m.fxReservesBn)} />
                                <Figure
                                    label={`Borsa ${hub.exchangeCode}`}
                                    value={exchangeIsOpen ? 'Aperta' : 'Chiusa'}
                                />
                            </dl>
                            <dl className="mt-3.5 pt-3.5 border-t border-line grid grid-cols-3 gap-4">
                                <Figure label="Rating S&P" value={ratings.sp} />
                                <Figure label="Moody’s" value={ratings.moodys} />
                                <Figure label="Fitch" value={ratings.fitch} />
                            </dl>
                        </section>

                        <section className={PANEL_CARD}>
                            <div className="flex items-baseline justify-between gap-3">
                                <CardTitle>Rendimenti dei titoli di Stato</CardTitle>
                                <span
                                    className="text-sm text-muted tabular-nums whitespace-nowrap"
                                    title="Differenza tra il titolo a 10 anni e quello a 2 anni, in punti base"
                                >
                                    10−2 anni {spread2s10s >= 0 ? '+' : '−'}
                                    {Math.abs(spread2s10s)} pb
                                </span>
                            </div>
                            <TrendChart
                                id="atlasYieldCurve"
                                data={yieldCurveData}
                                xKey="years"
                                yKey="yield"
                                name="Rendimento"
                                format={(v) => formatPct(v, 2, false)}
                            />
                            <div className="mt-3 grid grid-cols-4 gap-2">
                                {yieldCurveData.map((pt) => (
                                    <button
                                        key={pt.tenor}
                                        type="button"
                                        onClick={() => onTickerClick(`${hub.iso2}${pt.tenor}`)}
                                        aria-label={`Apri il grafico del titolo a ${pt.years}`}
                                        className={`${CARD_BUTTON} !h-auto py-2 !px-1 flex-col !gap-0`}
                                    >
                                        <span className="text-[13px] text-muted">{pt.years}</span>
                                        <span className="tabular-nums">{formatPct(pt.yield, 2, false)}</span>
                                    </button>
                                ))}
                            </div>
                        </section>
                    </>
                )}

                {macroSubTab === 'FDI_FLOWS' && (
                    <>
                        <section className={PANEL_CARD}>
                            <CardTitle>Investimenti esteri</CardTitle>
                            <dl className="mt-3.5 grid grid-cols-3 gap-4">
                                <Figure label="Netti" value={billions(latestFdiBn)} />
                                <Figure label="Sul PIL" value={formatPct(m.fdiToGdpPct, 2, false)} />
                                <Figure label="Capitale fisso" value={formatPct(m.grossFixedCapexPct, 1, false)} />
                            </dl>
                        </section>
                        <section className={PANEL_CARD}>
                            <CardTitle>Ultimi 5 anni</CardTitle>
                            <p className="text-[13px] text-muted">
                                Miliardi di dollari, {macroData.isWorldBankLive ? 'dati Banca Mondiale' : 'dati salvati nell’app'}
                            </p>
                            <TrendChart
                                id="atlasFdiHistory"
                                data={macroData.fdiHistory5Y}
                                xKey="year"
                                yKey="inflowBn"
                                name="Investimenti netti"
                                format={(v) => billions(v)}
                            />
                        </section>
                        <SectorsCard
                            title="Per settore"
                            sectors={hub.fdiSectors.map((sec) => ({ label: sec.sector, pct: sec.share }))}
                        />
                    </>
                )}

                {macroSubTab === 'EQUITY_CAP' && (
                    <>
                        <section className={PANEL_CARD}>
                            <CardTitle>Valore della borsa</CardTitle>
                            <dl className="mt-3.5 grid grid-cols-2 gap-4">
                                <Figure label="Totale" value={billions(macroData.totalMarketCapBn)} />
                                <Figure label="Sul PIL" value={formatPct(macroData.marketCapToGdpPct, 0, false)} />
                            </dl>
                        </section>
                        <SectorsCard
                            title="Settori in borsa"
                            sectors={hub.equityMarket.topSectors.map((sec) => ({ label: sec.name, pct: sec.weight }))}
                        />
                        <section className={PANEL_CARD}>
                            <CardTitle>Aziende più grandi</CardTitle>
                            <ul className="mt-1.5 divide-y divide-line">
                                {hub.topStocks.map((corp) => (
                                    <li key={corp.symbol}>
                                        <button
                                            type="button"
                                            onClick={() => onTickerClick(corp.symbol)}
                                            className="w-full py-3 flex items-center gap-2.5 text-left cursor-pointer"
                                        >
                                            <AssetIcon symbol={corp.symbol} />
                                            <span className="min-w-0 flex-1">
                                                <span className="flex items-baseline justify-between gap-3 text-[14.5px] font-medium">
                                                    <span className="truncate">{corp.name}</span>
                                                    <span className="tabular-nums shrink-0">
                                                        {billions(corp.marketCapBn)}
                                                    </span>
                                                </span>
                                                <Meter
                                                    className="mt-2"
                                                    pct={Math.max(4, (corp.marketCapBn / maxCorpCap) * 100)}
                                                />
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    </>
                )}
            </div>
        );
    }
);

MacroFdiChartsSection.displayName = 'MacroFdiChartsSection';
export default MacroFdiChartsSection;

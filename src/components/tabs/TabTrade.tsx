// ============================================================================
// TRADYX TAB 2: TRADE (src/components/tabs/TabTrade.tsx)
// Live chart on the left, order form on the right. Real prices come from
// tradeFeedService; stop loss and take profit reset when the asset changes.
// ============================================================================

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { formatCurrencyAmount, useSettingsStore } from '../../store/useSettingsStore';
import { PreselectedTradeAsset } from '../../store/useAtlasTradeStore';
import { TradeDirection, TradePsychology, EmotionalState, Trade } from '../../types/trade';
import {
    parseTradeNumber,
    parseOptionalTradeNumber,
    normalizeTradeRecord
} from '../../utils/tradeMath';
import {
    createSpeechRecognizer,
    isSpeechRecognitionSupported,
    parseVoiceTranscript,
    parseVoiceWithGemini,
    ParsedVoiceTrade
} from '../../services/voiceTradeParser';
import { parseTradingScreenshot } from '../../services/screenshotOcrService';
import { triggerHaptic } from '../../services/circuitBreakerService';
import { checkCurrentSessionDoomRisk } from '../../services/correlationOfDoomService';
import {
    Card,
    CARD_BUTTON,
    CARD_CLASS,
    CardTitle,
    FIELD,
    FIELD_LABEL,
    formatPct,
    Note,
    Page,
    pillClass,
    PRIMARY_BUTTON,
    SelectField,
    signTone,
    TEXT_LINK
} from '../ui/kit';
import { errorLabel, moodPhrase } from '../../lib/tradeLabels';
import { StoryCardModal } from '../StoryCardModal';
import { UlyssesProtocolModal } from '../UlyssesProtocolModal';
import { TradeLiveChartCard } from '../trade/TradeLiveChartCard';
import {
    TradeAssetPickerModal,
    TradeSelectedAsset,
    atlasAssetToSelectedTradeAsset,
    createCustomTradeAsset,
    formatAssetQuote
} from '../trade/TradeAssetPickerModal';
import {
    buildGlobalBaselineAssets,
    buildCountryLocalAssets
} from '../../services/atlasMarketService';
import {
    fetchTradeBatchQuotes,
    fetchTradeSymbolQuotes,
    subscribeTradeBinanceWs,
    isTradeWsConnected
} from '../trade/tradeFeedService';
import { resolveTradeSymbol } from '../trade/symbolMapper';
import { getMarketStatusInfo } from '../../lib/api-clients/marketHours';
import { useCurrency, unitToIsoCode } from '../../context/CurrencyContext';
import { AtlasLiveAsset } from '../../types/atlas';
import { GLOBAL_HUBS, UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';
import {
    CheckCircle2,
    Smile,
    Meh,
    Frown,
    Flame,
    Sparkles,
    Share2,
    RefreshCw,
    X,
    ShieldAlert,
    ShieldCheck,
    Globe,
    ChevronDown,
    TrendingDown,
    TrendingUp
} from 'lucide-react';

interface TabTradeProps {
    preselectedTradeAsset?: PreselectedTradeAsset | null;
    onClearPreselectedAsset?: () => void;
}

const QUICK_CHIPS = ['BTC/USD', 'ETH/USD', 'SOL/USD', 'SPX', 'NDX', 'AAPL', 'GOLD', 'EUR/USD'];

const STRATEGY_OPTIONS = [
    'Discrezionale / Nessuna',
    'Trend Following / Breakout',
    'Mean Reversion',
    'Liquidity Sweep',
    'Range Play',
    'Earnings Fade',
    'Momentum Scalp'
];

const ERROR_TAGS = ['FOMO', 'OVERTRADING', 'NO STOP LOSS', 'REVENGE TRADING', 'EARLY EXIT'];

const MOODS = [
    { id: 'CONFIDENCE', label: 'Fiducia', icon: Smile },
    { id: 'NEUTRAL', label: 'Calma', icon: Meh },
    { id: 'FEAR', label: 'Paura', icon: Frown }
] as const;

/** Price written in a field: comma for decimals, no thousands separator to stay easy to edit */
const toPriceInput = (price: number, decimals: number) => price.toFixed(decimals).replace('.', ',');

export const TabTrade: React.FC<TabTradeProps> = ({
    preselectedTradeAsset,
    onClearPreselectedAsset
}) => {
    const { trades, addTrade, draftTradeAsset, setDraftTradeAsset } = useTradeStore();
    const { currency: preferredCurrency, formatCurrency } = useCurrency();
    const {
        baseCurrency,
        formatMoney,
        convertFromLedger,
        monthlyBudget,
        maxRiskPerTrade,
        maxRiskType,
        propFirmShieldEnabled,
        propFirmMaxDailyLossPercent,
        propFirmAccountSize
    } = useSettingsStore();

    const safeTrades = Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES;

    // 1. Live Multi-Asset Catalog hydrated strictly from single batched `/api/quotes` + Binance WS
    const [liveCatalog, setLiveCatalog] = useState<AtlasLiveAsset[]>(() =>
        buildGlobalBaselineAssets()
    );
    const liveCatalogRef = useRef<AtlasLiveAsset[]>(liveCatalog);
    liveCatalogRef.current = liveCatalog;

    useEffect(() => {
        let active = true;

        const hydrateFromBatch = async () => {
            const quotes = await fetchTradeBatchQuotes();
            if (!active || Object.keys(quotes).length === 0) return;
            setLiveCatalog((prev) =>
                prev.map((item) => {
                    const up = item.symbol.toUpperCase();
                    const mapped = resolveTradeSymbol(up);
                    const hit =
                        quotes[up] ||
                        quotes[mapped.canonical] ||
                        (up === 'UKX' ? quotes.FTSE100 : undefined) ||
                        (up === 'CAC' ? quotes.CAC40 : undefined) ||
                        (up === 'XAU/USD' ? quotes.GOLD : undefined) ||
                        (up === 'WTI' ? quotes['WTI OIL'] : undefined);
                    if (!hit || hit.price <= 0) return item;
                    return {
                        ...item,
                        prevPrice: item.price > 0 ? item.price : hit.price,
                        price: hit.price,
                        changePct: hit.changePct,
                        dayHigh: hit.dayHigh ?? item.dayHigh,
                        dayLow: hit.dayLow ?? item.dayLow,
                        marketStatus: hit.marketStatus,
                        isRealQuote: true
                    };
                })
            );
        };

        void hydrateFromBatch();
        const pollTimer = setInterval(() => void hydrateFromBatch(), 30_000);

        const unsubWs = subscribeTradeBinanceWs((tick) => {
            if (!active || !tick.symbol || tick.price <= 0) return;
            const sym = tick.symbol.toUpperCase();
            setLiveCatalog((prev) =>
                prev.map((item) => {
                    const itemBase = item.symbol.toUpperCase().replace(/\/(USD|USDT)$/i, '');
                    if (item.category !== 'CRYPTO' || itemBase !== sym) return item;
                    return {
                        ...item,
                        prevPrice: item.price > 0 ? item.price : tick.price,
                        price: tick.price,
                        changePct: tick.change24h,
                        dayHigh: tick.high24h > 0 ? tick.high24h : item.dayHigh,
                        dayLow: tick.low24h > 0 ? tick.low24h : item.dayLow,
                        marketStatus: 'open',
                        isRealQuote: true
                    };
                })
            );
        });

        return () => {
            active = false;
            clearInterval(pollTimer);
            unsubWs();
        };
    }, []);

    // Helper: resolve any ticker cleanly via TRADE symbolMapper + live catalog
    const resolveAssetBySymbol = useCallback((rawSym: string): TradeSelectedAsset => {
        const mapped = resolveTradeSymbol(rawSym);
        const clean = mapped.canonical;
        const baseClean = clean.replace(/\/(USD|USDT)$/i, '');

        const match = liveCatalogRef.current.find(
            (a) =>
                a.symbol.toUpperCase() === clean ||
                a.symbol.toUpperCase() === baseClean ||
                a.symbol.toUpperCase() === rawSym.trim().toUpperCase() ||
                (clean === 'GOLD' && a.symbol.toUpperCase() === 'XAU/USD') ||
                (clean === 'WTI OIL' && a.symbol.toUpperCase() === 'WTI')
        );
        if (match) {
            const converted = atlasAssetToSelectedTradeAsset(match, null);
            return {
                ...converted,
                symbol: clean,
                decimals: mapped.decimals,
                unit: mapped.unit ?? converted.unit,
                baseUnit: mapped.baseUnit
            };
        }

        for (const hub of GLOBAL_HUBS) {
            if (hub.primaryIndex.symbol.toUpperCase() === clean) {
                const idx = buildCountryLocalAssets(hub).find(
                    (l) => l.symbol.toUpperCase() === clean
                );
                if (idx) return atlasAssetToSelectedTradeAsset(idx, hub);
            }
            const blue = hub.topStocks.find(
                (s) => !s.isPlaceholder && s.symbol.toUpperCase() === clean
            );
            if (blue) {
                const stk = buildCountryLocalAssets(hub).find(
                    (l) => l.symbol.toUpperCase() === clean
                );
                if (stk) return atlasAssetToSelectedTradeAsset(stk, hub);
            }
        }

        const custom = createCustomTradeAsset(clean);
        return {
            ...custom,
            symbol: clean,
            category: mapped.category,
            decimals: mapped.decimals,
            unit: mapped.unit,
            baseUnit: mapped.baseUnit
        };
    }, []);

    // 2. Selected Asset & Order Ticket State
    const [isAssetPickerOpen, setIsAssetPickerOpen] = useState<boolean>(false);
    const [selectedAsset, setSelectedAsset] = useState<TradeSelectedAsset>(() =>
        resolveAssetBySymbol('BTC/USD')
    );

    const [assetPair, setAssetPair] = useState<string>(() => selectedAsset.symbol);
    const [direction, setDirection] = useState<TradeDirection>('LONG');
    const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP'>('MARKET');
    const [leverage, setLeverage] = useState<number>(10);
    const [liveChartPrice, setLiveChartPrice] = useState<number>(0);

    const [entryPrice, setEntryPrice] = useState<string>('');
    const [stopLoss, setStopLoss] = useState<string>('');
    const [takeProfit, setTakeProfit] = useState<string>('');
    const [positionSize, setPositionSize] = useState<string>('1,00');
    const [notes, setNotes] = useState<string>('');

    // Collapsible Advanced Journaling State
    const [showAdvancedFields, setShowAdvancedFields] = useState<boolean>(false);
    const [exitPrice, setExitPrice] = useState<string>('');
    const [netPnlInput, setNetPnlInput] = useState<string>('');
    const [fees, setFees] = useState<string>('');
    const [strategy, setStrategy] = useState<string>('Trend Following / Breakout');
    const [riskReward, setRiskReward] = useState<string>('');
    const [psychology, setPsychology] = useState<TradePsychology | null>('CONFIDENCE');
    const [selectedErrors, setSelectedErrors] = useState<string[]>([]);

    // Voice-to-Trade, OCR & Pre-Trade AI Audit State
    const [isListening, setIsListening] = useState<boolean>(false);
    const [isProcessingVoice, setIsProcessingVoice] = useState<boolean>(false);
    const [voiceTranscript, setVoiceTranscript] = useState<string>('');
    const [isUploadingOcr, setIsUploadingOcr] = useState<boolean>(false);
    const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
    const [preTradeAudit, setPreTradeAudit] = useState<ParsedVoiceTrade | null>(null);
    const [showPreTradeReasoning, setShowPreTradeReasoning] = useState<boolean>(false);
    const speechRecognizerRef = useRef<any>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Ulysses Protocol & Story Card State
    const [showUlyssesModal, setShowUlyssesModal] = useState<boolean>(false);
    const [ulyssesReason, setUlyssesReason] = useState<string>('');
    const [pendingTradeData, setPendingTradeData] = useState<any | null>(null);
    const [isUlyssesUnlocked, setIsUlyssesUnlocked] = useState<boolean>(false);
    const [lastCommittedTrade, setLastCommittedTrade] = useState<Trade | null>(null);
    const [showStoryModal, setShowStoryModal] = useState<boolean>(false);
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

    // Sync selectedAsset & entryPrice whenever batch quotes arrive for the active symbol
    useEffect(() => {
        const up = selectedAsset.symbol.toUpperCase();
        const base = up.replace(/\/(USD|USDT)$/i, '');
        const hit = liveCatalog.find(
            (a) =>
                a.symbol.toUpperCase() === up ||
                a.symbol.toUpperCase() === base ||
                (up === 'GOLD' && a.symbol.toUpperCase() === 'XAU/USD') ||
                (up === 'WTI OIL' && a.symbol.toUpperCase() === 'WTI')
        );
        if (hit && hit.price > 0) {
            setSelectedAsset((prev) =>
                prev.price === hit.price && prev.changePct === hit.changePct
                    ? prev
                    : {
                          ...prev,
                          price: hit.price,
                          changePct: hit.changePct,
                          dayHigh: hit.dayHigh > 0 ? hit.dayHigh : prev.dayHigh,
                          dayLow: hit.dayLow > 0 ? hit.dayLow : prev.dayLow
                      }
            );
            setLiveChartPrice((p) => (p <= 0 ? hit.price : p));
            setEntryPrice((cur) => {
                const n = parseOptionalTradeNumber(cur);
                return !n || n <= 0 ? toPriceInput(hit.price, selectedAsset.decimals) : cur;
            });
        }
    }, [liveCatalog, selectedAsset.decimals, selectedAsset.symbol]);

    // I mercati fuori dal catalogo globale non sono nel batch: quota dedicata, cosi il prezzo
    // resta visibile e aggiornato anche se le candele non arrivano
    const selectedUp = selectedAsset.symbol.toUpperCase();
    const needsOwnQuote =
        selectedAsset.category !== 'CRYPTO' &&
        !liveCatalog.some((a) => a.symbol.toUpperCase() === selectedUp && a.price > 0);

    useEffect(() => {
        if (!needsOwnQuote) return;
        let active = true;
        const load = async () => {
            const hit = (await fetchTradeSymbolQuotes([selectedUp]))[selectedUp];
            if (!active || !hit) return;
            setSelectedAsset((prev) =>
                prev.symbol.toUpperCase() !== selectedUp
                    ? prev
                    : {
                          ...prev,
                          price: hit.price,
                          changePct: hit.changePct,
                          dayHigh: hit.dayHigh ?? prev.dayHigh,
                          dayLow: hit.dayLow ?? prev.dayLow
                      }
            );
            setLiveChartPrice((p) => (p <= 0 ? hit.price : p));
            setEntryPrice((cur) => {
                const n = parseOptionalTradeNumber(cur);
                return !n || n <= 0 ? toPriceInput(hit.price, selectedAsset.decimals) : cur;
            });
        };
        void load();
        const poll = setInterval(() => void load(), 30_000);
        return () => {
            active = false;
            clearInterval(poll);
        };
    }, [needsOwnQuote, selectedAsset.decimals, selectedUp]);

    // Unified clean switch on asset change: clears SL/TP, resets stale price, prefills real lastPrice
    const handleSelectTradeAsset = useCallback(
        (asset: TradeSelectedAsset, overrideDirection?: TradeDirection) => {
            const hasPrice = Number.isFinite(asset.price) && asset.price > 0;
            setSelectedAsset(asset);
            setAssetPair(asset.symbol);
            if (overrideDirection) setDirection(overrideDirection);
            setLiveChartPrice(hasPrice ? asset.price : 0);
            setEntryPrice(hasPrice ? toPriceInput(asset.price, asset.decimals) : '');
            setStopLoss('');
            setTakeProfit('');
            setExitPrice('');
            setNetPnlInput('');
        },
        []
    );

    // External trigger from Market Watch draft
    useEffect(() => {
        if (draftTradeAsset) {
            handleSelectTradeAsset(resolveAssetBySymbol(draftTradeAsset));
            setDraftTradeAsset(null);
        }
    }, [draftTradeAsset, handleSelectTradeAsset, resolveAssetBySymbol, setDraftTradeAsset]);

    // External trigger from ATLAS ("Trade" button)
    useEffect(() => {
        if (!preselectedTradeAsset) return;
        const resolved = resolveAssetBySymbol(preselectedTradeAsset.symbol);
        const hasLivePx =
            preselectedTradeAsset.price != null &&
            Number.isFinite(preselectedTradeAsset.price) &&
            preselectedTradeAsset.price > 0;
        const effectivePx = hasLivePx ? preselectedTradeAsset.price! : resolved.price;
        const dir =
            preselectedTradeAsset.direction === 'LONG' ||
            preselectedTradeAsset.direction === 'SHORT'
                ? preselectedTradeAsset.direction
                : undefined;

        handleSelectTradeAsset(
            {
                ...resolved,
                name: preselectedTradeAsset.name || resolved.name,
                price: effectivePx > 0 ? effectivePx : 0,
                unit: preselectedTradeAsset.currency || resolved.unit,
                exchangeOrCountry:
                    preselectedTradeAsset.sourceCountry || resolved.exchangeOrCountry
            },
            dir
        );
    }, [handleSelectTradeAsset, preselectedTradeAsset, resolveAssetBySymbol]);

    // Cleanup speech recognition on unmount
    const stopVoiceRecording = useCallback(() => {
        if (speechRecognizerRef.current) {
            try {
                if (typeof speechRecognizerRef.current.abort === 'function') {
                    speechRecognizerRef.current.abort();
                } else if (typeof speechRecognizerRef.current.stop === 'function') {
                    speechRecognizerRef.current.stop();
                }
            } catch {}
            speechRecognizerRef.current = null;
        }
        setIsListening(false);
    }, []);

    useEffect(() => () => stopVoiceRecording(), [stopVoiceRecording]);

    // 3. Risk / Reward & PnL Math
    const parsedEntryPrice = parseOptionalTradeNumber(entryPrice);
    const parsedExitPrice = parseOptionalTradeNumber(exitPrice);
    const parsedStopLoss = parseOptionalTradeNumber(stopLoss);
    const parsedTakeProfit = parseOptionalTradeNumber(takeProfit);
    const parsedSize = Math.max(0.000001, parseTradeNumber(positionSize, 1.0));
    const parsedFees = parseTradeNumber(fees, 0);
    const parsedDirectPnl = parseOptionalTradeNumber(netPnlInput);

    const hasEntryPrice = parsedEntryPrice !== undefined && parsedEntryPrice > 0;
    const hasExitPrice = parsedExitPrice !== undefined && parsedExitPrice > 0;
    const hasDirectPnl = parsedDirectPnl !== undefined;
    const isOpeningLivePosition = hasEntryPrice && !hasExitPrice && !hasDirectPnl;

    const plannedRiskTarget = useMemo(() => {
        if (!hasEntryPrice || parsedEntryPrice === undefined) {
            return { slRisk: undefined, tpTarget: undefined, autoRR: '' };
        }
        let slRisk: number | undefined;
        let tpTarget: number | undefined;
        let autoRR = '';

        if (parsedStopLoss !== undefined && parsedStopLoss > 0) {
            const diff =
                direction === 'LONG'
                    ? parsedStopLoss - parsedEntryPrice
                    : parsedEntryPrice - parsedStopLoss;
            slRisk = Number((diff * parsedSize).toFixed(2));
        }
        if (parsedTakeProfit !== undefined && parsedTakeProfit > 0) {
            const diff =
                direction === 'LONG'
                    ? parsedTakeProfit - parsedEntryPrice
                    : parsedEntryPrice - parsedTakeProfit;
            tpTarget = Number((diff * parsedSize).toFixed(2));
        }
        if (parsedStopLoss !== undefined && parsedTakeProfit !== undefined) {
            const riskDist = Math.abs(parsedEntryPrice - parsedStopLoss);
            const rewardDist = Math.abs(parsedTakeProfit - parsedEntryPrice);
            if (riskDist > 0 && rewardDist > 0) {
                autoRR = `1:${(rewardDist / riskDist).toFixed(1)}`;
            }
        }
        return { slRisk, tpTarget, autoRR };
    }, [hasEntryPrice, parsedEntryPrice, parsedStopLoss, parsedTakeProfit, parsedSize, direction]);

    const calculatedPnl = useMemo(() => {
        if (hasDirectPnl && parsedDirectPnl !== undefined) {
            return Number(parsedDirectPnl.toFixed(2));
        }
        if (
            !hasEntryPrice ||
            !hasExitPrice ||
            parsedEntryPrice === undefined ||
            parsedExitPrice === undefined
        ) {
            return 0;
        }
        const gross =
            direction === 'LONG'
                ? (parsedExitPrice - parsedEntryPrice) * parsedSize
                : (parsedEntryPrice - parsedExitPrice) * parsedSize;
        return Number((gross - parsedFees).toFixed(2));
    }, [
        hasDirectPnl,
        parsedDirectPnl,
        hasEntryPrice,
        hasExitPrice,
        parsedEntryPrice,
        parsedExitPrice,
        parsedSize,
        parsedFees,
        direction
    ]);

    const calculatedRoi = useMemo(() => {
        if (
            !hasEntryPrice ||
            !hasExitPrice ||
            parsedEntryPrice === undefined ||
            parsedExitPrice === undefined
        ) {
            return hasDirectPnl && parsedDirectPnl !== undefined
                ? parsedDirectPnl >= 0
                    ? '+10.0'
                    : '-5.0'
                : '0.0';
        }
        const diff =
            direction === 'LONG'
                ? (parsedExitPrice - parsedEntryPrice) / parsedEntryPrice
                : (parsedEntryPrice - parsedExitPrice) / parsedEntryPrice;
        return (diff * 100).toFixed(1);
    }, [
        hasEntryPrice,
        hasExitPrice,
        parsedEntryPrice,
        parsedExitPrice,
        direction,
        hasDirectPnl,
        parsedDirectPnl
    ]);

    const effectiveEntryNum =
        parsedEntryPrice && parsedEntryPrice > 0 ? parsedEntryPrice : liveChartPrice;
    const notionalTotal = effectiveEntryNum * parsedSize;
    const marginRequired = leverage > 0 ? notionalTotal / leverage : notionalTotal;
    const marginPctOfTotal = leverage > 0 ? (100 / leverage).toFixed(0) : '100';

    const slDistancePct = useMemo(() => {
        if (!parsedStopLoss || !effectiveEntryNum) return null;
        return direction === 'LONG'
            ? ((parsedStopLoss - effectiveEntryNum) / effectiveEntryNum) * 100
            : ((effectiveEntryNum - parsedStopLoss) / effectiveEntryNum) * 100;
    }, [parsedStopLoss, effectiveEntryNum, direction]);

    const tpDistancePct = useMemo(() => {
        if (!parsedTakeProfit || !effectiveEntryNum) return null;
        return direction === 'LONG'
            ? ((parsedTakeProfit - effectiveEntryNum) / effectiveEntryNum) * 100
            : ((effectiveEntryNum - parsedTakeProfit) / effectiveEntryNum) * 100;
    }, [parsedTakeProfit, effectiveEntryNum, direction]);

    // 4. Voice-to-Trade & Screenshot OCR Handlers
    const buildRiskPlanPayload = () => {
        const todayStr = new Date().toISOString().slice(0, 10);
        const dailyPnl = safeTrades
            .filter((t) => (t.created_at || '').startsWith(todayStr))
            .reduce((acc, t) => acc + (Number(t.pnl) || 0), 0);
        return {
            accountType: (propFirmShieldEnabled ? 'PROP_FIRM' : 'PERSONAL') as
                | 'PROP_FIRM'
                | 'PERSONAL',
            monthlyBudget,
            maxRiskPerTrade,
            maxRiskType,
            propFirmAccountSize,
            propFirmMaxDailyLossPct: propFirmMaxDailyLossPercent,
            dailyPnl: Number(dailyPnl.toFixed(2))
        };
    };

    const applyParsedTradeData = (parsed: any) => {
        const pair = parsed.asset_pair || parsed.asset;
        if (pair) {
            const resolved = resolveAssetBySymbol(pair);
            handleSelectTradeAsset(
                parsed.entry_price != null && Number(parsed.entry_price) > 0
                    ? { ...resolved, price: Number(parsed.entry_price) }
                    : resolved,
                parsed.direction
            );
        } else if (parsed.direction) {
            setDirection(parsed.direction);
        }
        if (parsed.entry_price != null) setEntryPrice(String(parsed.entry_price));
        if (parsed.stop_loss != null) setStopLoss(String(parsed.stop_loss));
        if (parsed.take_profit != null) setTakeProfit(String(parsed.take_profit));
        if (parsed.exit_price != null) setExitPrice(String(parsed.exit_price));
        const netPnl = parsed.pnl_netto != null ? parsed.pnl_netto : parsed.pnl;
        if (netPnl != null) setNetPnlInput(String(netPnl));
        if (parsed.position_size != null) setPositionSize(String(parsed.position_size));
        if (parsed.risk_reward) setRiskReward(parsed.risk_reward);
        if (parsed.psychology) setPsychology(parsed.psychology);
        if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
            setSelectedErrors(parsed.errors);
        }
        if (parsed.notes) setNotes(parsed.notes);
        if (parsed.pre_trade_check) {
            setPreTradeAudit(parsed);
            setShowPreTradeReasoning(false);
        }
    };

    const handleVoiceToggle = async () => {
        if (!isSpeechRecognitionSupported()) {
            setFeedbackMessage('Riconoscimento vocale non supportato dal browser corrente');
            setTimeout(() => setFeedbackMessage(null), 3500);
            return;
        }
        if (isListening) {
            stopVoiceRecording();
            triggerHaptic('calm');
            const transcript = voiceTranscript.trim();
            if (transcript) {
                setIsProcessingVoice(true);
                setFeedbackMessage('Sto leggendo il trade dettato…');
                try {
                    const parsed = await parseVoiceWithGemini(transcript, {
                        userRiskPlan: buildRiskPlanPayload()
                    });
                    applyParsedTradeData(parsed);
                    setFeedbackMessage('Modulo compilato e controllato.');
                } catch {
                    applyParsedTradeData(parseVoiceTranscript(transcript));
                    setFeedbackMessage('Modulo compilato.');
                } finally {
                    setIsProcessingVoice(false);
                    setTimeout(() => setFeedbackMessage(null), 3000);
                }
            }
            return;
        }

        triggerHaptic('click');
        setIsListening(true);
        try {
            const recognizer = createSpeechRecognizer(
                (t) => setVoiceTranscript(t),
                (err) => {
                    if (err === 'not-allowed') {
                        stopVoiceRecording();
                        setFeedbackMessage('Permesso microfono non concesso');
                        setTimeout(() => setFeedbackMessage(null), 3500);
                    }
                },
                () => {}
            );
            if (!recognizer) {
                stopVoiceRecording();
                return;
            }
            speechRecognizerRef.current = recognizer;
            recognizer.start();
        } catch {
            stopVoiceRecording();
            setFeedbackMessage('Impossibile avviare il microfono');
            setTimeout(() => setFeedbackMessage(null), 3500);
        }
    };

    const handleApplyTranscript = async () => {
        if (!voiceTranscript.trim()) return;
        setIsProcessingVoice(true);
        setFeedbackMessage('Sto controllando il trade…');
        try {
            triggerHaptic('calm');
            const parsed = await parseVoiceWithGemini(voiceTranscript, {
                userRiskPlan: buildRiskPlanPayload()
            });
            applyParsedTradeData(parsed);
            setFeedbackMessage('Modulo compilato e controllato.');
        } catch {
            applyParsedTradeData(parseVoiceTranscript(voiceTranscript));
            setFeedbackMessage('Modulo compilato.');
        } finally {
            setIsProcessingVoice(false);
            setTimeout(() => setFeedbackMessage(null), 3000);
        }
    };

    const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        try {
            const file = e.target.files?.[0];
            if (!file) return;
            setIsUploadingOcr(true);
            setFeedbackMessage('Sto leggendo lo screenshot…');
            triggerHaptic('click');

            const reader = new FileReader();
            reader.onload = async () => {
                try {
                    setScreenshotPreview((reader.result as string) || '');
                    const parsed = await parseTradingScreenshot(file);
                    applyParsedTradeData(parsed);
                    setFeedbackMessage('Modulo compilato dallo screenshot.');
                } catch {
                    setFeedbackMessage('Screenshot caricato.');
                } finally {
                    setIsUploadingOcr(false);
                    setTimeout(() => setFeedbackMessage(null), 3500);
                }
            };
            reader.onerror = () => {
                setIsUploadingOcr(false);
                setFeedbackMessage('Impossibile leggere il file immagine');
                setTimeout(() => setFeedbackMessage(null), 3000);
            };
            reader.readAsDataURL(file);
        } finally {
            if (e.target) e.target.value = '';
        }
    };

    // 5. Trade Submission & Ulysses Protocol
    const checkCriticalSequence = (): { isCritical: boolean; reason: string } => {
        if (selectedErrors.some((e) => e.toUpperCase().includes('REVENGE'))) {
            return {
                isCritical: true,
                reason: 'Rilevato tag REVENGE TRADING. Attivazione immediata del protocollo di frizione.'
            };
        }
        if (selectedErrors.some((e) => e.toUpperCase().includes('FOMO'))) {
            return {
                isCritical: true,
                reason: 'Rilevato tag FOMO. Attivazione della Triade Razionale pre-commit.'
            };
        }
        if (safeTrades.length >= 2) {
            const p1 = Number(safeTrades[0]?.pnl) || 0;
            const p2 = Number(safeTrades[1]?.pnl) || 0;
            if (p1 < 0 && p2 < 0) {
                return {
                    isCritical: true,
                    reason: `2 perdite consecutive registrate nella sessione (-$${Math.abs(p1)} e -$${Math.abs(p2)}).`
                };
            }
        }
        return { isCritical: false, reason: '' };
    };

    const executeCommit = async (data: any) => {
        setIsSubmitting(true);
        triggerHaptic('calm');
        try {
            await addTrade(data);
            const committed = normalizeTradeRecord({
                ...data,
                id: `trade-${Date.now()}`,
                created_at: new Date().toISOString()
            });
            setLastCommittedTrade(committed);
            setFeedbackMessage(
                committed.status === 'OPEN'
                    ? `Posizione aperta su ${committed.asset_pair}. La trovi in History.`
                    : 'Trade registrato. Lo trovi in History.'
            );
            setTimeout(() => setFeedbackMessage(null), 4000);
        } catch (err) {
            console.error('Error committing trade:', err);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const effectiveAsset = assetPair.trim().toUpperCase() || selectedAsset.symbol;
        const effectiveDirection: TradeDirection = direction === 'SHORT' ? 'SHORT' : 'LONG';
        const mappedEmotion: EmotionalState =
            psychology === 'CONFIDENCE'
                ? 'Disciplined'
                : psychology === 'FEAR'
                ? 'Anxious'
                : selectedErrors.includes('FOMO')
                ? 'FOMO'
                : 'Calm';

        const effectiveStatus: 'OPEN' | 'CLOSED' = isOpeningLivePosition ? 'OPEN' : 'CLOSED';
        const effectiveRR = riskReward.trim() || plannedRiskTarget.autoRR || undefined;
        const effectiveSource = preselectedTradeAsset
            ? 'ATLAS'
            : voiceTranscript
            ? 'VOICE'
            : screenshotPreview
            ? 'OCR'
            : 'MANUAL';

        const tradeData = {
            user_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
            asset_pair: effectiveAsset,
            symbol: effectiveAsset,
            direction: effectiveDirection,
            status: effectiveStatus,
            source: effectiveSource as 'ATLAS' | 'MANUAL' | 'VOICE' | 'OCR',
            strategy: strategy === 'Discrezionale / Nessuna' ? undefined : strategy,
            entry_price: parsedEntryPrice,
            entryPrice: parsedEntryPrice,
            entry: parsedEntryPrice,
            exit_price: parsedExitPrice,
            position_size: parsedSize,
            quantity: parsedSize,
            size: parsedSize,
            stop_loss: parsedStopLoss,
            stopLoss: parsedStopLoss,
            sl: parsedStopLoss,
            take_profit: parsedTakeProfit,
            takeProfit: parsedTakeProfit,
            tp: parsedTakeProfit,
            risk_reward: effectiveRR,
            fees: parsedFees,
            pnl: effectiveStatus === 'OPEN' ? 0 : calculatedPnl,
            roi: effectiveStatus === 'OPEN' ? 0 : parseTradeNumber(calculatedRoi, 0),
            emotional_state: mappedEmotion,
            psychology: psychology || undefined,
            errors: selectedErrors,
            notes:
                notes ||
                voiceTranscript ||
                (preselectedTradeAsset
                    ? `Ordine avviato da ATLAS (${preselectedTradeAsset.sourceCountry || preselectedTradeAsset.assetClass})`
                    : undefined),
            reasoning: notes || voiceTranscript || undefined
        };

        const critical = checkCriticalSequence();
        if (critical.isCritical && !isUlyssesUnlocked) {
            setPendingTradeData(tradeData);
            setUlyssesReason(critical.reason);
            setShowUlyssesModal(true);
            return;
        }

        await executeCommit(tradeData);
        setIsUlyssesUnlocked(false);
    };

    const doomRisk = useMemo(() => checkCurrentSessionDoomRisk(safeTrades), [safeTrades]);
    const openPositionsList = useMemo(
        () => safeTrades.filter((t) => t.status === 'OPEN'),
        [safeTrades]
    );
    const openPositionSummary = useMemo(() => {
        const refTrade = openPositionsList[0] || safeTrades[0];
        if (!refTrade) return undefined;
        return `${refTrade.asset_pair} ${formatMoney(Number(refTrade.pnl) || 0, true)}`;
    }, [openPositionsList, safeTrades, formatMoney]);

    const [showDoomDetails, setShowDoomDetails] = useState<boolean>(false);
    // Hidden when the pattern is the built-in example and not the user's own trades
    const doomNotice = useMemo(() => {
        const p = doomRisk.pattern;
        if (!doomRisk.isAtRisk || !p || p.id.startsWith('doom-default') || p.averageLoss <= 0) {
            return null;
        }
        const [moment, hours] = p.timeSlot.startsWith('Mattina')
            ? ['mattina', 'Prima delle 12:00']
            : p.timeSlot.startsWith('Sera')
            ? ['sera', 'Dopo le 18:00']
            : ['pomeriggio', 'Tra le 12:00 e le 18:00'];
        const loss = formatCurrencyAmount(
            convertFromLedger(p.averageLoss),
            baseCurrency,
            false,
            0
        );
        const mood = moodPhrase(p.emotion);
        return {
            title: `Occhio ${p.dayName === 'Domenica' ? 'alla' : 'al'} ${p.dayName.toLowerCase()} ${moment}.`,
            text:
                p.sampleSize > 1
                    ? `${hours} perdi in media ${loss}${mood ? ` quando operi ${mood}` : ''}. Riduci la quantità.`
                    : `${hours} hai perso ${loss}${mood ? ` operando ${mood}` : ''}. Riduci la quantità.`,
            details: `Calcolato su ${p.sampleSize} ${
                p.sampleSize === 1 ? 'trade registrato' : 'trade registrati'
            } in quel momento della settimana, ${p.winRate}% vinti.${
                p.sampleSize < 3 ? ' È un segnale debole: serve qualche trade in più per confermarlo.' : ''
            }`
        };
    }, [doomRisk, baseCurrency, convertFromLedger]);

    const activeMarketOpen = getMarketStatusInfo(selectedAsset.category).isOpen;
    const isCryptoWsLive = selectedAsset.category === 'CRYPTO' && isTradeWsConnected();

    const riskAbs = Math.abs(plannedRiskTarget.slRisk ?? 0);
    const rewardAbs = Math.abs(plannedRiskTarget.tpTarget ?? 0);
    const riskRewardText = riskReward || plannedRiskTarget.autoRR;
    const formatUnitAmount = (amount: number, showSign = false) => {
        const text = formatAssetQuote(Math.abs(amount), 2, selectedAsset.unit);
        const sign = amount < 0 ? '−' : showSign && amount > 0 ? '+' : '';
        return amount === 0 ? '0,00' : `${sign}${text}`;
    };
    const applyTypedTicker = () => {
        const trimmed = assetPair.trim().toUpperCase();
        if (trimmed && trimmed !== selectedAsset.symbol.toUpperCase()) {
            handleSelectTradeAsset(resolveAssetBySymbol(trimmed));
        }
    };

    return (
        <Page>
            {/* Hidden file input for OCR screenshot upload */}
            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleScreenshotUpload}
                className="hidden"
            />

            {/* Asset sent from Atlas */}
            {preselectedTradeAsset && (
                <Note
                    tone="blue"
                    icon={Globe}
                    action={
                        onClearPreselectedAsset && (
                            <button
                                type="button"
                                onClick={onClearPreselectedAsset}
                                className="w-11 h-11 -my-3 -mr-3 inline-flex items-center justify-center text-muted hover:text-text cursor-pointer shrink-0"
                                aria-label="Chiudi avviso di Atlas"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )
                    }
                >
                    Asset scelto in Atlas: <strong>{preselectedTradeAsset.symbol}</strong>
                    {preselectedTradeAsset.sourceCountry
                        ? `, ${preselectedTradeAsset.sourceCountry}`
                        : ''}
                </Note>
            )}

            {/* Confirmation */}
            {feedbackMessage && (
                <Note
                    tone="positive"
                    icon={CheckCircle2}
                    role="status"
                    action={
                        lastCommittedTrade && (
                            <button
                                type="button"
                                onClick={() => setShowStoryModal(true)}
                                className={TEXT_LINK}
                            >
                                <Share2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                                Condividi
                            </button>
                        )
                    }
                >
                    {feedbackMessage}
                </Note>
            )}

            {/* Risky moment, only when it comes from the user's own trades */}
            {doomNotice && (
                <Note
                    tone="amber"
                    icon={Flame}
                    action={
                        <button
                            type="button"
                            onClick={() => setShowDoomDetails((v) => !v)}
                            aria-expanded={showDoomDetails}
                            className="min-h-[44px] -my-3 text-sm font-semibold hover:underline underline-offset-4 cursor-pointer shrink-0"
                        >
                            {showDoomDetails ? 'Chiudi' : 'Dettagli'}
                        </button>
                    }
                >
                    <strong className="font-semibold">{doomNotice.title}</strong> {doomNotice.text}
                    {showDoomDetails && <p className="mt-1.5 text-text/80">{doomNotice.details}</p>}
                </Note>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-3 md:gap-5 items-stretch min-w-0">
                <div className="min-w-0 flex flex-col gap-3 md:gap-5">
                    <TradeLiveChartCard
                        selectedAsset={selectedAsset}
                        onOpenAssetPicker={() => setIsAssetPickerOpen(true)}
                        onQuickSelectSymbol={(sym) => {
                            triggerHaptic('click');
                            handleSelectTradeAsset(resolveAssetBySymbol(sym));
                        }}
                        quickChips={QUICK_CHIPS}
                        stopLossStr={stopLoss}
                        takeProfitStr={takeProfit}
                        onLivePriceTick={(px) => {
                            if (!Number.isFinite(px) || px <= 0) return;
                            setLiveChartPrice(px);
                            setEntryPrice((cur) => {
                                const parsed = parseOptionalTradeNumber(cur);
                                return !parsed || parsed <= 0
                                    ? toPriceInput(px, selectedAsset.decimals)
                                    : cur;
                            });
                        }}
                        openPositionsCount={openPositionsList.length}
                        openPositionSummary={openPositionSummary}
                        isListening={isListening}
                        isProcessingVoice={isProcessingVoice}
                        isUploadingOcr={isUploadingOcr}
                        screenshotPreview={screenshotPreview}
                        onVoiceToggle={handleVoiceToggle}
                        onTriggerScreenshot={() => fileInputRef.current?.click()}
                        onClearScreenshot={() => setScreenshotPreview(null)}
                    />

                    {/* Dictated trade and check */}
                    {(isListening || voiceTranscript || preTradeAudit) && (
                        <Card className="flex flex-col gap-4">
                            <div className="flex items-center justify-between gap-3">
                                <CardTitle>Trade dettato</CardTitle>
                                {isListening && (
                                    <span className="text-sm text-muted inline-flex items-center gap-2">
                                        <span className="w-2 h-2 rounded-full bg-negative motion-safe:animate-pulse" />
                                        In ascolto
                                    </span>
                                )}
                            </div>

                            <textarea
                                rows={3}
                                value={voiceTranscript}
                                onChange={(e) => setVoiceTranscript(e.target.value)}
                                aria-label="Testo del trade dettato"
                                placeholder="Per esempio: long su SPX, entrata 7300, stop 7250, target 7420"
                                className={`${FIELD} !h-auto py-3 resize-none placeholder:text-muted`}
                            />

                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={handleApplyTranscript}
                                    disabled={!voiceTranscript.trim() || isProcessingVoice}
                                    className={`${PRIMARY_BUTTON} flex-1`}
                                >
                                    {isProcessingVoice ? (
                                        <RefreshCw className="w-4 h-4 animate-spin" />
                                    ) : (
                                        <Sparkles className="w-4 h-4" />
                                    )}
                                    Compila e controlla
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setVoiceTranscript('');
                                        setPreTradeAudit(null);
                                    }}
                                    className={`${CARD_BUTTON} md:!h-11`}
                                >
                                    Pulisci
                                </button>
                            </div>

                            {preTradeAudit?.pre_trade_check && (() => {
                                const check = preTradeAudit.pre_trade_check;
                                const isWarn =
                                    check.verdict !== 'APPROVATO' || check.risk_plan_violation;
                                const verdict = check.verdict.replace('_', ' ').toLowerCase();
                                return (
                                    <Note
                                        tone={isWarn ? 'amber' : 'positive'}
                                        icon={isWarn ? ShieldAlert : ShieldCheck}
                                    >
                                        <strong className="font-semibold">
                                            Controllo prima del trade: {verdict}
                                        </strong>
                                        <p>{check.atlas_macro_note}</p>
                                        {preTradeAudit.internal_reasoning &&
                                            preTradeAudit.internal_reasoning.length > 0 && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setShowPreTradeReasoning((v) => !v)
                                                        }
                                                        aria-expanded={showPreTradeReasoning}
                                                        className="min-h-[44px] text-sm font-medium hover:underline underline-offset-4 cursor-pointer"
                                                    >
                                                        {showPreTradeReasoning
                                                            ? 'Nascondi il ragionamento'
                                                            : 'Mostra il ragionamento'}
                                                    </button>
                                                    {showPreTradeReasoning && (
                                                        <ol className="list-decimal pl-5 space-y-1 text-sm">
                                                            {preTradeAudit.internal_reasoning.map(
                                                                (step, idx) => (
                                                                    <li key={idx}>{step}</li>
                                                                )
                                                            )}
                                                        </ol>
                                                    )}
                                                </>
                                            )}
                                    </Note>
                                );
                            })()}
                        </Card>
                    )}
                </div>

                {/* Order form */}
                <form onSubmit={handleFormSubmit} className={`${CARD_CLASS} flex flex-col gap-4`}>
                    <div className="flex items-center justify-between gap-3">
                        <h2 className="text-lg font-semibold tracking-[-0.01em]">Nuova operazione</h2>
                        <input
                            type="text"
                            value={assetPair}
                            onChange={(e) => setAssetPair(e.target.value.toUpperCase())}
                            onBlur={applyTypedTicker}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    applyTypedTicker();
                                }
                            }}
                            aria-label="Simbolo dell'asset"
                            title="Scrivi un altro simbolo per cambiare asset"
                            className="w-28 h-11 md:h-8 px-2 rounded-lg bg-transparent text-right text-sm text-muted hover:bg-raised focus:bg-bg focus:text-text outline-none"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Direzione">
                        {(['LONG', 'SHORT'] as const).map((dir) => {
                            const isActive = direction === dir;
                            const Icon = dir === 'LONG' ? TrendingUp : TrendingDown;
                            const tone = dir === 'LONG' ? 'tone-positive' : 'tone-negative';
                            return (
                                <button
                                    key={dir}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => {
                                        triggerHaptic('click');
                                        setDirection(dir);
                                    }}
                                    className={`${tone} h-[50px] rounded-[14px] text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                                        isActive ? 'tone-fill' : 'tint tone-text'
                                    }`}
                                >
                                    <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                                    {dir === 'LONG' ? 'Long' : 'Short'}
                                </button>
                            );
                        })}
                    </div>

                    <div>
                        <label htmlFor="trade-order-type" className={FIELD_LABEL}>
                            Tipo di ordine
                        </label>
                        <SelectField
                            id="trade-order-type"
                            value={orderType}
                            onChange={(v) => setOrderType(v as 'MARKET' | 'LIMIT' | 'STOP')}
                        >
                            <option value="MARKET">A mercato</option>
                            <option value="LIMIT">Limite</option>
                            <option value="STOP">Stop, in rottura</option>
                        </SelectField>
                    </div>

                    <div>
                        <label htmlFor="trade-entry" className={FIELD_LABEL}>
                            Prezzo di entrata{selectedAsset.unit ? ` (${selectedAsset.unit})` : ''}
                        </label>
                        <div className="relative">
                            <input
                                id="trade-entry"
                                type="text"
                                inputMode="decimal"
                                value={entryPrice}
                                onChange={(e) => setEntryPrice(e.target.value)}
                                placeholder="In attesa del prezzo"
                                className={`${FIELD} !pr-32 placeholder:text-muted`}
                            />
                            <button
                                type="button"
                                onClick={() => {
                                    if (liveChartPrice > 0) {
                                        setEntryPrice(
                                            toPriceInput(liveChartPrice, selectedAsset.decimals)
                                        );
                                    }
                                }}
                                title="Usa l'ultimo prezzo"
                                className="absolute right-0 inset-y-0 px-3.5 inline-flex items-center gap-1.5 text-[13.5px] text-muted hover:text-text cursor-pointer"
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        activeMarketOpen ? 'bg-positive' : 'bg-muted'
                                    }`}
                                />
                                {isCryptoWsLive || activeMarketOpen ? 'in tempo reale' : 'chiusura'}
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="min-w-0">
                            <label htmlFor="trade-size" className={FIELD_LABEL}>
                                Quantità
                            </label>
                            <div className="relative">
                                <input
                                    id="trade-size"
                                    type="text"
                                    inputMode="decimal"
                                    value={positionSize}
                                    onChange={(e) => setPositionSize(e.target.value)}
                                    placeholder="1,00"
                                    className={`${FIELD} !pr-14 placeholder:text-muted`}
                                />
                                <span className="absolute right-3.5 inset-y-0 inline-flex items-center text-[13.5px] text-muted pointer-events-none">
                                    {selectedAsset.baseUnit}
                                </span>
                            </div>
                        </div>
                        <div className="min-w-0">
                            <label htmlFor="trade-leverage" className={FIELD_LABEL}>
                                Leva
                            </label>
                            <SelectField
                                id="trade-leverage"
                                value={String(leverage)}
                                onChange={(v) => setLeverage(Number(v))}
                            >
                                {[1, 5, 10, 20, 30].map((x) => (
                                    <option key={x} value={x}>
                                        {x}x
                                    </option>
                                ))}
                            </SelectField>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        {(
                            [
                                ['trade-sl', 'Stop loss', stopLoss, setStopLoss, slDistancePct],
                                ['trade-tp', 'Take profit', takeProfit, setTakeProfit, tpDistancePct]
                            ] as const
                        ).map(([id, label, value, setValue, distance]) => (
                            <div key={id} className="min-w-0">
                                <label htmlFor={id} className={FIELD_LABEL}>
                                    {label}
                                </label>
                                <input
                                    id={id}
                                    type="text"
                                    inputMode="decimal"
                                    value={value}
                                    onChange={(e) => setValue(e.target.value)}
                                    placeholder="Facoltativo"
                                    className={`${FIELD} placeholder:text-muted`}
                                />
                                {distance !== null && (
                                    <span className="block mt-1 text-xs text-muted tabular-nums">
                                        {formatPct(distance, 2)} dall&apos;entrata
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="rounded-[14px] bg-bg p-4">
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-sm text-muted">Rischio / rendimento</span>
                            <span className="text-base font-semibold tabular-nums">
                                {riskRewardText
                                    ? riskRewardText.replace(/\s*:\s*/, ' : ').replace('.', ',')
                                    : '—'}
                            </span>
                        </div>
                        <div
                            className="mt-3 h-2.5 rounded-full overflow-hidden flex gap-0.5 bg-raised"
                            aria-hidden="true"
                        >
                            {riskAbs > 0 && (
                                <span className="bg-negative" style={{ flex: `${riskAbs} 1 0%` }} />
                            )}
                            {rewardAbs > 0 && (
                                <span className="bg-positive" style={{ flex: `${rewardAbs} 1 0%` }} />
                            )}
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-3 text-sm font-medium tabular-nums">
                            <span className={signTone(plannedRiskTarget.slRisk ?? 0)}>
                                {plannedRiskTarget.slRisk !== undefined ? (
                                    formatUnitAmount(plannedRiskTarget.slRisk, true)
                                ) : (
                                    <span className="font-normal text-muted">Aggiungi stop loss</span>
                                )}
                            </span>
                            <span className={`${signTone(plannedRiskTarget.tpTarget ?? 0)} text-right`}>
                                {plannedRiskTarget.tpTarget !== undefined ? (
                                    formatUnitAmount(plannedRiskTarget.tpTarget, true)
                                ) : (
                                    <span className="font-normal text-muted">e take profit</span>
                                )}
                            </span>
                        </div>
                    </div>

                    <dl className="space-y-1.5 text-sm">
                        <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-muted">Margine richiesto</dt>
                            <dd className="text-[15px] font-semibold tabular-nums">
                                {marginRequired > 0 ? formatUnitAmount(marginRequired) : '—'}
                            </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-3 text-[13px] text-muted">
                            <dt>Valore totale</dt>
                            <dd className="text-right tabular-nums">
                                {notionalTotal > 0 ? formatUnitAmount(notionalTotal) : '—'}
                                {notionalTotal > 0 &&
                                    unitToIsoCode(selectedAsset.unit) !== preferredCurrency.code &&
                                    `, circa ${formatCurrency(notionalTotal, {
                                        fromCurrency: unitToIsoCode(selectedAsset.unit),
                                        includeSign: false
                                    })}`}
                            </dd>
                        </div>
                    </dl>

                    <div>
                        <label htmlFor="trade-notes" className={FIELD_LABEL}>
                            Note
                        </label>
                        <textarea
                            id="trade-notes"
                            rows={3}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Perché apri questo trade?"
                            className={`${FIELD} !h-auto py-3 !font-normal placeholder:text-muted resize-none`}
                        />
                    </div>

                    <div>
                        <button
                            type="button"
                            onClick={() => setShowAdvancedFields((v) => !v)}
                            aria-expanded={showAdvancedFields}
                            className="w-full h-11 md:h-8 flex items-center justify-between text-[15px] font-medium cursor-pointer"
                        >
                            Opzioni avanzate
                            <ChevronDown
                                className={`w-[18px] h-[18px] transition-transform ${
                                    showAdvancedFields ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                            />
                        </button>

                        {showAdvancedFields && (
                            <div className="mt-3 flex flex-col gap-4">
                                <div className="grid grid-cols-2 gap-3 items-end">
                                    {(
                                        [
                                            ['trade-exit', 'Prezzo di uscita', exitPrice, setExitPrice, 'Vuoto = aperta'],
                                            [
                                                'trade-pnl',
                                                `Risultato (${baseCurrency.symbol})`,
                                                netPnlInput,
                                                setNetPnlInput,
                                                'Es. +350'
                                            ],
                                            ['trade-fees', `Commissioni (${baseCurrency.symbol})`, fees, setFees, '0,00']
                                        ] as const
                                    ).map(([id, label, value, setValue, placeholder]) => (
                                        <div key={id} className="min-w-0">
                                            <label htmlFor={id} className={FIELD_LABEL}>
                                                {label}
                                            </label>
                                            <input
                                                id={id}
                                                type="text"
                                                inputMode="decimal"
                                                value={value}
                                                onChange={(e) => setValue(e.target.value)}
                                                placeholder={placeholder}
                                                className={`${FIELD} placeholder:text-muted`}
                                            />
                                        </div>
                                    ))}
                                    <div className="min-w-0">
                                        <label htmlFor="trade-strategy" className={FIELD_LABEL}>
                                            Strategia
                                        </label>
                                        <SelectField
                                            id="trade-strategy"
                                            value={strategy}
                                            onChange={setStrategy}
                                        >
                                            {STRATEGY_OPTIONS.map((opt) => (
                                                <option key={opt} value={opt}>
                                                    {opt}
                                                </option>
                                            ))}
                                        </SelectField>
                                    </div>
                                </div>

                                {!isOpeningLivePosition && (
                                    <div className="flex items-center justify-between gap-3 text-sm">
                                        <span className="text-muted">
                                            {hasDirectPnl ? 'Risultato inserito' : 'Risultato stimato'}
                                        </span>
                                        <strong
                                            className={`font-semibold tabular-nums ${signTone(calculatedPnl)}`}
                                        >
                                            {formatMoney(calculatedPnl, true)} (
                                            {formatPct(parseTradeNumber(calculatedRoi, 0))})
                                        </strong>
                                    </div>
                                )}

                                <div role="group" aria-label="Come ti senti">
                                    <span className={FIELD_LABEL}>Come ti senti</span>
                                    <div className="grid grid-cols-3 gap-2">
                                        {MOODS.map(({ id, label, icon: MoodIcon }) => (
                                            <button
                                                key={id}
                                                type="button"
                                                aria-pressed={psychology === id}
                                                onClick={() => {
                                                    triggerHaptic('click');
                                                    setPsychology((prev) => (prev === id ? null : id));
                                                }}
                                                className={`${pillClass(psychology === id, true)} !px-2`}
                                            >
                                                <MoodIcon className="w-4 h-4" aria-hidden="true" />
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div role="group" aria-label="Errori commessi">
                                    <span className={FIELD_LABEL}>Errori commessi</span>
                                    <div className="flex flex-wrap gap-2">
                                        {ERROR_TAGS.map((err) => {
                                            const isSelected = selectedErrors.includes(err);
                                            return (
                                                <button
                                                    key={err}
                                                    type="button"
                                                    aria-pressed={isSelected}
                                                    onClick={() => {
                                                        triggerHaptic('click');
                                                        setSelectedErrors((prev) =>
                                                            prev.includes(err)
                                                                ? prev.filter((x) => x !== err)
                                                                : [...prev, err]
                                                        );
                                                    }}
                                                    className={pillClass(isSelected, true)}
                                                >
                                                    {errorLabel(err)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className={`${PRIMARY_BUTTON} !h-[52px] w-full mt-auto !text-base`}
                    >
                        {isSubmitting ? 'Salvataggio…' : 'Registra il trade'}
                    </button>
                </form>
            </div>

            {/* Multi-Asset Picker Modal */}
            <TradeAssetPickerModal
                isOpen={isAssetPickerOpen}
                onClose={() => setIsAssetPickerOpen(false)}
                activeSymbol={selectedAsset.symbol}
                liveGlobalAssets={liveCatalog}
                onSelectAsset={(asset) => {
                    triggerHaptic('click');
                    handleSelectTradeAsset(asset);
                }}
            />

            {showStoryModal && lastCommittedTrade && (
                <StoryCardModal
                    trade={lastCommittedTrade}
                    onClose={() => setShowStoryModal(false)}
                />
            )}

            <UlyssesProtocolModal
                isOpen={showUlyssesModal}
                reason={ulyssesReason}
                onUnlockSuccess={async () => {
                    setShowUlyssesModal(false);
                    setIsUlyssesUnlocked(true);
                    if (pendingTradeData) {
                        const committed = { ...pendingTradeData };
                        setPendingTradeData(null);
                        await executeCommit(committed);
                    }
                }}
                onClose={() => {
                    setShowUlyssesModal(false);
                    setPendingTradeData(null);
                }}
                onTakeBreak={(minutes) => {
                    setShowUlyssesModal(false);
                    setPendingTradeData(null);
                    setFeedbackMessage(
                        `Pausa strategica di ${minutes} minuti attivata. Capitale emotivo e finanziario protetto.`
                    );
                    setTimeout(() => setFeedbackMessage(null), 4500);
                }}
            />
        </Page>
    );
};

export default TabTrade;

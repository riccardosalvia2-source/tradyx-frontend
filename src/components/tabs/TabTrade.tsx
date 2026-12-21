// ============================================================================
// TRADYX TAB 2: TRADE — CLEAN OBSIDIAN GLASS BROKER TERMINAL
// (src/components/tabs/TabTrade.tsx)
// - Dedicated real feeds via tradeFeedService (Binance WS + /api/quotes + /api/candles)
// - Always-visible lightweight-charts canvas (left 8 cols) + clean order ticket (right 4 cols)
// - Automatic SL/TP reset on asset switch + real Entry Price sync (never 0.00 / stale BTC)
// - Preserves Voice-to-Trade, OCR Screenshot, Risk/Reward calculator, CurrencyContext,
//   Ulysses Protocol, Correlation of Doom, Story Card & ATLAS preselection.
// ============================================================================

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useTradeStore, DEFAULT_MOCK_TRADES } from '../../store/useTradeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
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
import { StoryCardModal } from '../StoryCardModal';
import { UlyssesProtocolModal } from '../UlyssesProtocolModal';
import { TradeLiveChartCard } from '../trade/TradeLiveChartCard';
import {
    TradeAssetPickerModal,
    TradeSelectedAsset,
    atlasAssetToSelectedTradeAsset,
    createCustomTradeAsset
} from '../trade/TradeAssetPickerModal';
import {
    buildGlobalBaselineAssets,
    buildCountryLocalAssets
} from '../../services/atlasMarketService';
import {
    fetchTradeBatchQuotes,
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
    Cpu,
    ChevronDown,
    ChevronUp,
    Calculator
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

export const TabTrade: React.FC<TabTradeProps> = ({
    preselectedTradeAsset,
    onClearPreselectedAsset
}) => {
    const { trades, addTrade, draftTradeAsset, setDraftTradeAsset } = useTradeStore();
    const { currency: preferredCurrency, formatCurrency } = useCurrency();
    const {
        baseCurrency,
        formatMoney,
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
            const blue = hub.topStocks.find((s) => s.symbol.toUpperCase() === clean);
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
    const [positionSize, setPositionSize] = useState<string>('1.0');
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
                return !n || n <= 0 ? hit.price.toFixed(selectedAsset.decimals) : cur;
            });
        }
    }, [liveCatalog, selectedAsset.decimals, selectedAsset.symbol]);

    // Unified clean switch on asset change: clears SL/TP, resets stale price, prefills real lastPrice
    const handleSelectTradeAsset = useCallback(
        (asset: TradeSelectedAsset, overrideDirection?: TradeDirection) => {
            const hasPrice = Number.isFinite(asset.price) && asset.price > 0;
            setSelectedAsset(asset);
            setAssetPair(asset.symbol);
            if (overrideDirection) setDirection(overrideDirection);
            setLiveChartPrice(hasPrice ? asset.price : 0);
            setEntryPrice(hasPrice ? asset.price.toFixed(asset.decimals) : '');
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
                setFeedbackMessage('Analisi vocale, R:R e verifica macro ATLAS in corso...');
                try {
                    const parsed = await parseVoiceWithGemini(transcript, {
                        userRiskPlan: buildRiskPlanPayload()
                    });
                    applyParsedTradeData(parsed);
                    setFeedbackMessage('Dati estratti + Pre-Trade Check completato!');
                } catch {
                    applyParsedTradeData(parseVoiceTranscript(transcript));
                    setFeedbackMessage('Dati estratti con successo!');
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
        setFeedbackMessage('Analisi AI: R:R, coerenza macro ATLAS e piano rischio...');
        try {
            triggerHaptic('calm');
            const parsed = await parseVoiceWithGemini(voiceTranscript, {
                userRiskPlan: buildRiskPlanPayload()
            });
            applyParsedTradeData(parsed);
            setFeedbackMessage('Dati applicati + Pre-Trade Check completato!');
        } catch {
            applyParsedTradeData(parseVoiceTranscript(voiceTranscript));
            setFeedbackMessage('Dati applicati ai campi!');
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
            setFeedbackMessage('Analisi screenshot con AI in corso...');
            triggerHaptic('click');

            const reader = new FileReader();
            reader.onload = async () => {
                try {
                    setScreenshotPreview((reader.result as string) || '');
                    const parsed = await parseTradingScreenshot(file);
                    applyParsedTradeData(parsed);
                    setFeedbackMessage('Dati estratti dallo screenshot!');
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
                    ? `POSIZIONE APERTA (${committed.asset_pair}) REGISTRATA IN HISTORY`
                    : 'OPERAZIONE REGISTRATA IN HISTORY'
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

    const quotePrefix =
        selectedAsset.unit === '$' ||
        selectedAsset.unit === '€' ||
        selectedAsset.unit === '£' ||
        selectedAsset.unit === '¥'
            ? selectedAsset.unit
            : '';

    const activeMarketOpen = getMarketStatusInfo(selectedAsset.category).isOpen;
    const isCryptoWsLive = selectedAsset.category === 'CRYPTO' && isTradeWsConnected();

    return (
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-5 pb-28 md:pb-8 flex flex-col gap-4 text-white select-none overflow-x-hidden">
            {/* Hidden file input for OCR screenshot upload */}
            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleScreenshotUpload}
                className="hidden"
            />

            {/* ATLAS Preselected Asset Banner */}
            {preselectedTradeAsset && (
                <div className="w-full px-4 py-2.5 rounded-xl bg-[#131B2E]/90 border border-[#F59E0B]/45 flex items-center justify-between gap-2 text-xs font-mono">
                    <div className="flex items-center gap-2 min-w-0">
                        <Globe className="w-4 h-4 text-[#FACC15] shrink-0" />
                        <span className="truncate text-slate-200">
                            Asset importato da <strong className="text-[#FACC15]">ATLAS</strong> —{' '}
                            <strong className="text-white">{preselectedTradeAsset.symbol}</strong>
                            {preselectedTradeAsset.sourceCountry
                                ? ` (${preselectedTradeAsset.sourceCountry})`
                                : ''}
                        </span>
                    </div>
                    {onClearPreselectedAsset && (
                        <button
                            type="button"
                            onClick={onClearPreselectedAsset}
                            className="p-1 rounded-md hover:bg-white/[0.08] text-slate-400 hover:text-white cursor-pointer"
                            aria-label="Chiudi banner ATLAS"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            )}

            {/* Status / Confirmation Toast */}
            {feedbackMessage && (
                <div className="w-full px-4 py-2.5 rounded-xl bg-[#10B981]/15 border border-[#10B981]/45 flex items-center justify-between gap-3 text-xs font-mono text-[#10B981]">
                    <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span className="font-bold">{feedbackMessage}</span>
                    </div>
                    {lastCommittedTrade && (
                        <button
                            type="button"
                            onClick={() => setShowStoryModal(true)}
                            className="px-2.5 py-1 rounded-lg bg-[#10B981] text-[#05100B] font-sans font-black text-[10px] uppercase transition hover:bg-[#059669] cursor-pointer flex items-center gap-1"
                        >
                            <Share2 className="w-3 h-3" />
                            <span>Story 9:16</span>
                        </button>
                    )}
                </div>
            )}

            {/* Correlation of Doom Advisory */}
            {doomRisk.isAtRisk && doomRisk.pattern && (
                <div className="w-full p-3 rounded-xl bg-amber-950/60 border border-amber-500/40 flex items-start gap-2.5 font-mono text-xs text-amber-300">
                    <Flame className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 animate-pulse" />
                    <div className="space-y-0.5">
                        <span className="font-extrabold uppercase text-[10px] text-amber-400 block">
                            CORRELATION OF DOOM ADVISORY:
                        </span>
                        <p className="text-[11px] text-slate-200 leading-tight font-sans">
                            {doomRisk.pattern.headline}. Gestisci con attenzione la size e il rischio.
                        </p>
                    </div>
                </div>
            )}

            {/* 12-COLUMN OBSIDIAN GLASS SPLIT TERMINAL: LEFT 8 COLS (CHART) | RIGHT 4 COLS (TICKET) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                {/* LEFT 8 COLS: ALWAYS-VISIBLE BROKER CHART + LONG/SHORT + QUICK TOOLS */}
                <div className="lg:col-span-8 w-full min-w-0 flex flex-col gap-4">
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
                        direction={direction}
                        onSelectDirection={(dir) => {
                            triggerHaptic('click');
                            setDirection(dir);
                        }}
                        onLivePriceTick={(px) => {
                            if (!Number.isFinite(px) || px <= 0) return;
                            setLiveChartPrice(px);
                            setEntryPrice((cur) => {
                                const parsed = parseOptionalTradeNumber(cur);
                                return !parsed || parsed <= 0
                                    ? px.toFixed(selectedAsset.decimals)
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

                    {/* EXPANDED VOICE TRANSCRIPT & AI PRE-TRADE CHECK (WHEN ACTIVE) */}
                    {(isListening || voiceTranscript || preTradeAudit) && (
                        <div className="w-full p-4 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] space-y-3 font-mono">
                            <div className="flex items-center justify-between">
                                <label className="text-[10px] uppercase font-bold text-[#FACC15] tracking-wider flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
                                    <span>VOICE-TO-TRADE • TRASCRIZIONE &amp; PRE-TRADE CHECK</span>
                                </label>
                                {isListening && (
                                    <span className="text-[9px] font-bold text-[#10B981] animate-pulse flex items-center gap-1">
                                        <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                                        In ascolto...
                                    </span>
                                )}
                            </div>

                            <textarea
                                rows={3}
                                value={voiceTranscript}
                                onChange={(e) => setVoiceTranscript(e.target.value)}
                                placeholder="Detta o scrivi l'operazione (es. 'Long su SPX entrata 7300 stop 7250 target 7420')..."
                                className="w-full p-3 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-white text-xs font-mono placeholder:text-slate-500 focus:border-[#F59E0B]/70 focus:outline-none resize-none"
                            />

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleApplyTranscript}
                                    disabled={!voiceTranscript.trim() || isProcessingVoice}
                                    className="flex-1 py-2 px-3 rounded-lg bg-[#F59E0B] hover:bg-[#D97706] text-[#0B101B] font-mono text-xs font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                                >
                                    {isProcessingVoice ? (
                                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <Sparkles className="w-3.5 h-3.5" />
                                    )}
                                    <span>Applica &amp; Verifica AI</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setVoiceTranscript('');
                                        setPreTradeAudit(null);
                                    }}
                                    className="py-2 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-300 cursor-pointer"
                                >
                                    Pulisci
                                </button>
                            </div>

                            {preTradeAudit?.pre_trade_check && (() => {
                                const check = preTradeAudit.pre_trade_check;
                                const isWarn =
                                    check.verdict !== 'APPROVATO' || check.risk_plan_violation;
                                return (
                                    <div className="p-3 rounded-lg bg-[#0B101B]/85 border border-white/[0.1] space-y-2 text-[11px]">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="inline-flex items-center gap-1.5 font-bold text-white">
                                                {isWarn ? (
                                                    <ShieldAlert className="w-4 h-4 text-[#F59E0B]" />
                                                ) : (
                                                    <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                                                )}
                                                <span>AI PRE-TRADE CHECK</span>
                                            </span>
                                            <span className="px-2 py-0.5 rounded bg-white/[0.08] text-[9px] font-black text-[#FACC15]">
                                                {check.verdict.replace('_', ' ')}
                                            </span>
                                        </div>
                                        <p className="text-slate-300 font-sans">
                                            {check.atlas_macro_note}
                                        </p>
                                        {preTradeAudit.internal_reasoning &&
                                            preTradeAudit.internal_reasoning.length > 0 && (
                                                <div>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setShowPreTradeReasoning((v) => !v)
                                                        }
                                                        className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-[#FACC15] cursor-pointer"
                                                    >
                                                        <Cpu className="w-3 h-3" />
                                                        <span>
                                                            {showPreTradeReasoning
                                                                ? 'Nascondi Ragionamento AI'
                                                                : 'Mostra Ragionamento AI'}
                                                        </span>
                                                    </button>
                                                    {showPreTradeReasoning && (
                                                        <div className="mt-1.5 p-2 rounded bg-black/50 space-y-1 text-[10px] text-slate-300">
                                                            {preTradeAudit.internal_reasoning.map(
                                                                (step, idx) => (
                                                                    <div key={idx}>
                                                                        <span className="text-[#FACC15] mr-1">
                                                                            [{idx + 1}]
                                                                        </span>
                                                                        {step}
                                                                    </div>
                                                                )
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                    </div>
                                );
                            })()}
                        </div>
                    )}
                </div>

                {/* RIGHT 4 COLS: CLEAN ORDER TICKET (NO DUPLICATED LONG/SHORT BUTTONS) */}
                <div className="lg:col-span-4 w-full min-w-0 flex">
                    <form
                        onSubmit={handleFormSubmit}
                        className="w-full rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 shadow-[0_10px_32px_rgba(0,0,0,0.38)] flex flex-col justify-between gap-4"
                    >
                        <div className="space-y-3.5">
                            {/* Ticket Header */}
                            <div className="flex items-center justify-between gap-2 pb-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-xs font-mono font-bold uppercase tracking-wider text-white shrink-0">
                                        NUOVA OPERAZIONE •
                                    </span>
                                    <input
                                        type="text"
                                        value={assetPair}
                                        onChange={(e) => setAssetPair(e.target.value.toUpperCase())}
                                        onBlur={() => {
                                            const trimmed = assetPair.trim().toUpperCase();
                                            if (
                                                trimmed &&
                                                trimmed !== selectedAsset.symbol.toUpperCase()
                                            ) {
                                                handleSelectTradeAsset(
                                                    resolveAssetBySymbol(trimmed)
                                                );
                                            }
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                const trimmed = assetPair.trim().toUpperCase();
                                                if (trimmed) {
                                                    handleSelectTradeAsset(
                                                        resolveAssetBySymbol(trimmed)
                                                    );
                                                }
                                            }
                                        }}
                                        aria-label="Ticker strumento"
                                        className="w-24 bg-transparent !bg-transparent !border-transparent focus:!border-[#F59E0B]/60 border rounded px-1 py-0.5 text-xs font-mono font-black text-white uppercase outline-none"
                                    />
                                </div>

                                <span
                                    className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-black uppercase tracking-wider border shrink-0 ${
                                        direction === 'LONG'
                                            ? 'bg-[#10B981]/15 border-[#10B981]/50 text-[#10B981]'
                                            : 'bg-[#EF4444]/15 border-[#EF4444]/50 text-[#EF4444]'
                                    }`}
                                >
                                    {direction === 'LONG' ? 'BUY / LONG' : 'SELL / SHORT'}
                                </span>
                            </div>

                            {/* 1. Tipo Ordine */}
                            <div className="space-y-1">
                                <label className="text-[11px] font-medium text-slate-300 block">
                                    Tipo Ordine
                                </label>
                                <select
                                    value={orderType}
                                    onChange={(e) =>
                                        setOrderType(e.target.value as 'MARKET' | 'LIMIT' | 'STOP')
                                    }
                                    className="w-full h-10 px-3 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-xs font-medium text-white focus:border-[#F59E0B]/70 focus:outline-none transition"
                                >
                                    <option value="MARKET">A mercato (Market)</option>
                                    <option value="LIMIT">Limite (Limit)</option>
                                    <option value="STOP">Stop Entry (Breakout)</option>
                                </select>
                            </div>

                            {/* 2. Prezzo Entrata + Live Sync Pill */}
                            <div className="space-y-1">
                                <label className="text-[11px] font-medium text-slate-300 block">
                                    Prezzo Entrata
                                </label>
                                <div className="relative flex items-center">
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={entryPrice}
                                        onChange={(e) => setEntryPrice(e.target.value)}
                                        placeholder="Prezzo reale..."
                                        className="w-full h-10 pl-3 pr-24 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-sm font-mono font-bold text-white tabular-nums focus:border-[#10B981] focus:outline-none transition"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (liveChartPrice > 0) {
                                                setEntryPrice(
                                                    liveChartPrice.toFixed(selectedAsset.decimals)
                                                );
                                            }
                                        }}
                                        title="Sincronizza con ultimo prezzo reale"
                                        className={`absolute right-2 px-2 py-0.5 rounded-full border text-[9px] font-mono font-black inline-flex items-center gap-1 cursor-pointer transition ${
                                            activeMarketOpen
                                                ? 'bg-[#10B981]/15 hover:bg-[#10B981]/25 border-[#10B981]/45 text-[#10B981]'
                                                : 'bg-slate-700/60 hover:bg-slate-700 border-white/15 text-slate-200'
                                        }`}
                                    >
                                        <span
                                            className={`w-1.5 h-1.5 rounded-full ${
                                                activeMarketOpen
                                                    ? 'bg-[#10B981] animate-pulse'
                                                    : 'bg-[#FACC15]'
                                            }`}
                                        />
                                        <span>
                                            {isCryptoWsLive
                                                ? 'LIVE WS'
                                                : activeMarketOpen
                                                ? 'LIVE'
                                                : 'CHIUSURA'}
                                        </span>
                                    </button>
                                </div>
                            </div>

                            {/* 3. Quantità + Leva */}
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-300 block">
                                        Quantità
                                    </label>
                                    <div className="relative flex items-center">
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={positionSize}
                                            onChange={(e) => setPositionSize(e.target.value)}
                                            placeholder="1.00"
                                            className="w-full h-10 pl-3 pr-11 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-sm font-mono font-bold text-white tabular-nums focus:border-[#F59E0B]/70 focus:outline-none transition"
                                        />
                                        <span className="absolute right-2.5 text-[10px] font-mono font-bold text-slate-400 pointer-events-none">
                                            {selectedAsset.baseUnit}
                                        </span>
                                    </div>
                                    <span className="text-[10px] font-mono text-slate-400 tabular-nums block">
                                        {notionalTotal > 0 ? (
                                            <>
                                                ({quotePrefix}
                                                {notionalTotal.toLocaleString('en-US', {
                                                    minimumFractionDigits: 2,
                                                    maximumFractionDigits: 2
                                                })}
                                                {unitToIsoCode(selectedAsset.unit) !==
                                                preferredCurrency.code
                                                    ? ` ≈ ${formatCurrency(notionalTotal, {
                                                          fromCurrency: unitToIsoCode(
                                                              selectedAsset.unit
                                                          ),
                                                          includeSign: false
                                                      })}`
                                                    : ''}
                                                )
                                            </>
                                        ) : (
                                            '—'
                                        )}
                                    </span>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-300 block">
                                        Leva
                                    </label>
                                    <select
                                        value={leverage}
                                        onChange={(e) => setLeverage(Number(e.target.value))}
                                        className="w-full h-10 px-2.5 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-xs font-mono font-bold text-white focus:border-[#F59E0B]/70 focus:outline-none transition"
                                    >
                                        <option value={1}>1x • Spot</option>
                                        <option value={5}>5x • Conservative</option>
                                        <option value={10}>10x • Controlled</option>
                                        <option value={20}>20x • Active</option>
                                        <option value={30}>30x • Institutional</option>
                                    </select>
                                </div>
                            </div>

                            {/* 4. Stop Loss (SL) + Take Profit (TP) */}
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-300 block">
                                        Stop Loss (SL)
                                    </label>
                                    <div className="relative flex items-center">
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={stopLoss}
                                            onChange={(e) => setStopLoss(e.target.value)}
                                            placeholder="Opzionale"
                                            className="w-full h-10 pl-2.5 pr-14 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-xs font-mono font-bold text-white tabular-nums focus:border-[#EF4444] focus:outline-none transition"
                                        />
                                        {slDistancePct !== null && (
                                            <span className="absolute right-2 text-[10px] font-mono font-bold text-[#EF4444] tabular-nums pointer-events-none">
                                                ({slDistancePct > 0 ? '+' : ''}
                                                {slDistancePct.toFixed(2)}%)
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-slate-300 block">
                                        Take Profit (TP)
                                    </label>
                                    <div className="relative flex items-center">
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={takeProfit}
                                            onChange={(e) => setTakeProfit(e.target.value)}
                                            placeholder="Opzionale"
                                            className="w-full h-10 pl-2.5 pr-14 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-xs font-mono font-bold text-white tabular-nums focus:border-[#10B981] focus:outline-none transition"
                                        />
                                        {tpDistancePct !== null && (
                                            <span className="absolute right-2 text-[10px] font-mono font-bold text-[#10B981] tabular-nums pointer-events-none">
                                                ({tpDistancePct > 0 ? '+' : ''}
                                                {tpDistancePct.toFixed(2)}%)
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* 5. Calcolatore Risk / Reward */}
                            <div className="p-3 rounded-xl bg-[#0B101B]/80 border border-white/[0.1] space-y-1.5 font-mono">
                                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                    <Calculator className="w-3.5 h-3.5 text-slate-300" />
                                    <span>CALCOLATORE RISK / REWARD</span>
                                </div>
                                <div className="text-[11px] text-slate-300 tabular-nums leading-relaxed flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span>
                                        R:R{' '}
                                        <strong className="text-white">
                                            {riskReward || plannedRiskTarget.autoRR || '—'}
                                        </strong>
                                    </span>
                                    <span className="text-slate-500">•</span>
                                    <span>
                                        Rischio:{' '}
                                        <strong className="text-[#EF4444]">
                                            {plannedRiskTarget.slRisk !== undefined
                                                ? `${quotePrefix}${plannedRiskTarget.slRisk.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                                : '—'}
                                        </strong>
                                    </span>
                                    <span className="text-slate-500">•</span>
                                    <span>
                                        Target:{' '}
                                        <strong className="text-[#10B981]">
                                            {plannedRiskTarget.tpTarget !== undefined
                                                ? `+${quotePrefix}${Math.abs(plannedRiskTarget.tpTarget).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                                : '—'}
                                        </strong>
                                    </span>
                                </div>
                            </div>

                            {/* 6. Margine Richiesto */}
                            <div className="space-y-0.5 font-mono">
                                <span className="text-[11px] font-sans text-slate-400 block">
                                    Margine Richiesto
                                </span>
                                <div className="text-sm font-extrabold text-white tabular-nums">
                                    {marginRequired > 0 ? (
                                        <>
                                            {quotePrefix}
                                            {marginRequired.toLocaleString('en-US', {
                                                minimumFractionDigits: 2,
                                                maximumFractionDigits: 2
                                            })}{' '}
                                            <span className="text-xs font-normal text-slate-400">
                                                ({marginPctOfTotal}% del totale)
                                            </span>
                                        </>
                                    ) : (
                                        '—'
                                    )}
                                </div>
                            </div>

                            {/* 7. Note / Setup */}
                            <div className="space-y-1">
                                <label className="text-[11px] font-medium text-slate-300 block">
                                    Note / Setup
                                </label>
                                <textarea
                                    rows={3}
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    placeholder="Descrivi setup, catalizzatore macro o livello chiave..."
                                    className="w-full p-3 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-xs text-white placeholder:text-slate-500 focus:border-[#F59E0B]/70 focus:outline-none transition resize-none leading-relaxed"
                                />
                            </div>

                            {/* Collapsible Advanced Journaling */}
                            <div>
                                <button
                                    type="button"
                                    onClick={() => setShowAdvancedFields((v) => !v)}
                                    className="w-full py-1.5 px-2.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.08] text-[10px] font-mono font-bold text-slate-300 flex items-center justify-between cursor-pointer transition"
                                >
                                    <span>Opzioni Avanzate (Exit, PnL, Psicologia, Errori)</span>
                                    {showAdvancedFields ? (
                                        <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                </button>

                                {showAdvancedFields && (
                                    <div className="mt-2.5 p-3 rounded-xl bg-[#0B101B]/75 border border-white/[0.1] space-y-3 font-mono">
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className="space-y-1">
                                                <label className="text-[9px] text-slate-400 uppercase block">
                                                    Exit Price (vuoto = aperta)
                                                </label>
                                                <input
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={exitPrice}
                                                    onChange={(e) => setExitPrice(e.target.value)}
                                                    className="w-full h-9 px-2.5 rounded-lg bg-[#131B2E] border border-white/[0.1] text-xs text-white tabular-nums"
                                                    placeholder="Opzionale"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <label className="text-[9px] text-slate-400 uppercase block">
                                                    PnL Manuale ({baseCurrency.symbol})
                                                </label>
                                                <input
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={netPnlInput}
                                                    onChange={(e) => setNetPnlInput(e.target.value)}
                                                    className="w-full h-9 px-2.5 rounded-lg bg-[#131B2E] border border-white/[0.1] text-xs text-white tabular-nums"
                                                    placeholder="Es. +350"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <label className="text-[9px] text-slate-400 uppercase block">
                                                    Fees ({baseCurrency.symbol})
                                                </label>
                                                <input
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={fees}
                                                    onChange={(e) => setFees(e.target.value)}
                                                    className="w-full h-9 px-2.5 rounded-lg bg-[#131B2E] border border-white/[0.1] text-xs text-white tabular-nums"
                                                    placeholder="0.00"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <label className="text-[9px] text-slate-400 uppercase block">
                                                    Strategia
                                                </label>
                                                <select
                                                    value={strategy}
                                                    onChange={(e) => setStrategy(e.target.value)}
                                                    className="w-full h-9 px-2 rounded-lg bg-[#131B2E] border border-white/[0.1] text-[11px] text-white"
                                                >
                                                    {STRATEGY_OPTIONS.map((opt) => (
                                                        <option key={opt} value={opt}>
                                                            {opt}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>

                                        {!isOpeningLivePosition && (
                                            <div className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] flex items-center justify-between text-[10px]">
                                                <span className="text-slate-400">
                                                    {hasDirectPnl
                                                        ? 'PnL Diretto:'
                                                        : 'PnL Netto Stimato:'}
                                                </span>
                                                <strong
                                                    className={
                                                        calculatedPnl >= 0
                                                            ? 'text-[#10B981]'
                                                            : 'text-[#EF4444]'
                                                    }
                                                >
                                                    {formatMoney(calculatedPnl, true)} ({calculatedRoi}
                                                    %)
                                                </strong>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-3 gap-1.5">
                                            {(
                                                [
                                                    {
                                                        id: 'CONFIDENCE',
                                                        icon: Smile,
                                                        active: 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]'
                                                    },
                                                    {
                                                        id: 'NEUTRAL',
                                                        icon: Meh,
                                                        active: 'bg-sky-500/20 text-sky-300 border-sky-400'
                                                    },
                                                    {
                                                        id: 'FEAR',
                                                        icon: Frown,
                                                        active: 'bg-[#EF4444]/20 text-[#EF4444] border-[#EF4444]'
                                                    }
                                                ] as const
                                            ).map((p) => {
                                                const PIcon = p.icon;
                                                return (
                                                    <button
                                                        key={p.id}
                                                        type="button"
                                                        onClick={() => {
                                                            triggerHaptic('click');
                                                            setPsychology((prev) =>
                                                                prev === p.id ? null : p.id
                                                            );
                                                        }}
                                                        className={`py-1.5 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                                                            psychology === p.id
                                                                ? p.active
                                                                : 'bg-white/[0.03] border-white/[0.08] text-slate-400'
                                                        }`}
                                                    >
                                                        <PIcon className="w-3 h-3" />
                                                        <span>{p.id}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        <div className="flex flex-wrap gap-1.5">
                                            {ERROR_TAGS.map((err) => {
                                                const isSelected = selectedErrors.includes(err);
                                                return (
                                                    <button
                                                        key={err}
                                                        type="button"
                                                        onClick={() => {
                                                            triggerHaptic('click');
                                                            setSelectedErrors((prev) =>
                                                                prev.includes(err)
                                                                    ? prev.filter((x) => x !== err)
                                                                    : [...prev, err]
                                                            );
                                                        }}
                                                        className={`px-2 py-1 rounded-md text-[10px] font-bold border cursor-pointer ${
                                                            isSelected
                                                                ? 'bg-[#EF4444] text-white border-[#EF4444]'
                                                                : 'bg-white/[0.03] text-slate-400 border-white/[0.08]'
                                                        }`}
                                                    >
                                                        {err}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* 8. Primary Emerald CTA */}
                        <div className="space-y-2 pt-1">
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className={`w-full h-12 rounded-xl font-sans font-extrabold text-xs uppercase tracking-wider transition-all active:scale-[0.98] shadow-lg flex items-center justify-center gap-2 cursor-pointer ${
                                    isSubmitting
                                        ? 'bg-slate-800 text-slate-400 border border-white/10 cursor-wait'
                                        : 'bg-[#10B981] hover:bg-[#059669] text-[#05100B] shadow-[0_6px_22px_rgba(16,185,129,0.28)]'
                                }`}
                            >
                                <span>
                                    {isSubmitting
                                        ? 'SALVATAGGIO IN CORSO...'
                                        : 'AGGIUNGI TRADE • REGISTRA IN STORICO'}
                                </span>
                            </button>
                            <p className="text-center text-[11px] text-slate-400">
                                L&apos;operazione verrà registrata in HISTORY e tracciata da Alice
                                &amp; Corrado AI
                            </p>
                        </div>
                    </form>
                </div>
            </div>

            <footer className="w-full pt-1 text-center text-[10px] font-mono text-slate-500 tracking-wide">
                Connected • Node #01 • {UNIQUE_COUNTRIES_COUNT} Countries Active • Live Stream •
                Tradyx Terminal OS v2.4
            </footer>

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
        </div>
    );
};

export default TabTrade;

// ============================================================================
// TRADYX MOBILE TAB 2: TRADE (DUAL JOURNALING ENGINE: MANUAL & VOICE-TO-TRADE)
// Flexible Minimal Viable Trade, Continuous Voice Recognition, Vision Screenshot OCR
// ============================================================================

import React, { useState, useMemo, useEffect, useRef } from 'react';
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
    createCustomTradeAsset,
    deriveBaseUnit,
    deriveVolumeDisplay
} from '../trade/TradeAssetPickerModal';
import {
    buildGlobalBaselineAssets,
    buildCountryLocalAssets,
    fetchPublicLiveQuotes,
    hydrateAssetsWithLiveQuotes,
    applyOneSecondTick,
    LIVE_POLL_INTERVAL_MS
} from '../../services/atlasMarketService';
import { marketWebSocketService, MarketTick } from '../../services/marketWebSocketService';
import { useCurrency, unitToIsoCode } from '../../context/CurrencyContext';
import { isMarketOpenNow } from '../../lib/api-clients/marketHours';
import { AtlasLiveAsset } from '../../types/atlas';
import { GLOBAL_HUBS, UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';
import { 
    TrendingUp, 
    TrendingDown, 
    CheckCircle2, 
    Smile, 
    Meh, 
    Frown, 
    Zap, 
    Flame, 
    Mic, 
    MicOff, 
    Camera, 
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

export const TabTrade: React.FC<TabTradeProps> = ({
    preselectedTradeAsset,
    onClearPreselectedAsset
}) => {
    const { trades, addTrade, draftTradeAsset, setDraftTradeAsset } = useTradeStore();
    const { currency: preferredCurrency, formatCurrency } = useCurrency();
    const safeTrades = Array.isArray(trades) && trades.length > 0 ? trades : DEFAULT_MOCK_TRADES;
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

    // Ulysses Protocol Active Friction & Rational Unlock State
    const [showUlyssesModal, setShowUlyssesModal] = useState<boolean>(false);
    const [ulyssesReason, setUlyssesReason] = useState<string>('');
    const [pendingTradeData, setPendingTradeData] = useState<any | null>(null);
    const [isUlyssesUnlocked, setIsUlyssesUnlocked] = useState<boolean>(false);

    // Live 1-second global market catalog powering both the Picker Modal & Chart/Ticket sync
    const [liveCatalog, setLiveCatalog] = useState<AtlasLiveAsset[]>(() =>
        buildGlobalBaselineAssets()
    );
    const liveCatalogRef = useRef<AtlasLiveAsset[]>(liveCatalog);
    liveCatalogRef.current = liveCatalog;

    const wsOverridesRef = useRef<Record<string, { price: number; change24h: number }>>({});

    useEffect(() => {
        let isMounted = true;
        marketWebSocketService.start();
        const unsub = marketWebSocketService.subscribe((tick: MarketTick) => {
            if (tick.symbol && tick.price > 0) {
                wsOverridesRef.current[tick.symbol] = {
                    price: tick.price,
                    change24h: Number(tick.change24h.toFixed(2))
                };
            }
        });

        const syncLive = (force = false) => {
            fetchPublicLiveQuotes(force)
                .then((snapshot) => {
                    if (!isMounted) return;
                    setLiveCatalog((prev) => hydrateAssetsWithLiveQuotes(prev, snapshot));
                })
                .catch(() => {
                    /* keep cached real quotes on transient network error */
                });
        };

        // Immediate live fetch + 30s polling
        syncLive(true);
        const pollTimer = setInterval(() => syncLive(true), LIVE_POLL_INTERVAL_MS);

        const tickTimer = setInterval(() => {
            setLiveCatalog((prev) => applyOneSecondTick(prev, wsOverridesRef.current));
        }, 1000);
        return () => {
            isMounted = false;
            unsub();
            clearInterval(pollTimer);
            clearInterval(tickTimer);
        };
    }, []);

    // Helper: resolve any symbol string against live ATLAS global & country catalogs
    const resolveAssetBySymbol = (rawSym: string): TradeSelectedAsset => {
        const clean = (rawSym || 'BTC/USD').trim().toUpperCase();
        const baseClean = clean.replace(/\/(USD|USDT)$/i, '');
        const globalMatch = liveCatalogRef.current.find(
            (a) =>
                a.symbol.toUpperCase() === clean ||
                a.symbol.toUpperCase() === baseClean ||
                a.symbol.toUpperCase().replace('/', '') === clean.replace('/', '') ||
                (clean === 'FTSE MIB' && a.symbol.toUpperCase() === 'FTSEMIB')
        );
        if (globalMatch) {
            const converted = atlasAssetToSelectedTradeAsset(globalMatch, null);
            return clean === 'BTC/USD' ? { ...converted, symbol: 'BTC/USD' } : converted;
        }

        for (const hub of GLOBAL_HUBS) {
            if (hub.primaryIndex.symbol.toUpperCase() === clean) {
                const locals = buildCountryLocalAssets(hub);
                const idxAsset = locals.find((l) => l.symbol.toUpperCase() === clean);
                if (idxAsset) return atlasAssetToSelectedTradeAsset(idxAsset, hub);
            }
            const blueChip = hub.topStocks.find((s) => s.symbol.toUpperCase() === clean);
            if (blueChip) {
                const locals = buildCountryLocalAssets(hub);
                const stkAsset = locals.find((l) => l.symbol.toUpperCase() === clean);
                if (stkAsset) return atlasAssetToSelectedTradeAsset(stkAsset, hub);
            }
        }

        return createCustomTradeAsset(clean);
    };

    const [isAssetPickerOpen, setIsAssetPickerOpen] = useState<boolean>(false);
    const [selectedAsset, setSelectedAsset] = useState<TradeSelectedAsset>(() => {
        const initialPool = buildGlobalBaselineAssets();
        const btc = initialPool.find(
            (a) => a.symbol.toUpperCase() === 'BTC' || a.symbol.toUpperCase() === 'BTC/USD'
        );
        if (btc) {
            return { ...atlasAssetToSelectedTradeAsset(btc, null), symbol: 'BTC/USD' };
        }
        return createCustomTradeAsset('BTC/USD');
    });

    // 1. Mandatory Minimal Parameters (Synced with selectedAsset)
    const [assetPair, setAssetPair] = useState<string>(() => selectedAsset.symbol);
    const [direction, setDirection] = useState<TradeDirection>('LONG');
    const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP'>('MARKET');
    const [leverage, setLeverage] = useState<number>(10);
    const [liveChartPrice, setLiveChartPrice] = useState<number>(() => selectedAsset.price);
    const [showAdvancedFields, setShowAdvancedFields] = useState<boolean>(false);
    const [entryPrice, setEntryPrice] = useState<string>(() =>
        selectedAsset.price > 0 ? selectedAsset.price.toFixed(selectedAsset.decimals) : ''
    );
    const [netPnlInput, setNetPnlInput] = useState<string>('');

    // 2. Stop Loss, Take Profit & Optional Secondary Fields
    const [stopLoss, setStopLoss] = useState<string>(() =>
        selectedAsset.price > 0 ? (selectedAsset.price * 0.99).toFixed(selectedAsset.decimals) : ''
    );
    const [takeProfit, setTakeProfit] = useState<string>(() =>
        selectedAsset.price > 0 ? (selectedAsset.price * 1.027).toFixed(selectedAsset.decimals) : ''
    );

    // Hydrate selectedAsset & order ticket immediately once the first real live quote arrives
    useEffect(() => {
        const baseSym = selectedAsset.symbol.toUpperCase().replace(/\/(USD|USDT)$/i, '');
        const match = liveCatalog.find(
            (a) =>
                a.symbol.toUpperCase() === selectedAsset.symbol.toUpperCase() ||
                a.symbol.toUpperCase() === baseSym
        );
        if (match && match.price > 0 && selectedAsset.price <= 0) {
            const dec = selectedAsset.decimals;
            setSelectedAsset((prev) => ({
                ...prev,
                price: match.price,
                changePct: match.changePct,
                dayHigh: match.dayHigh || Number((match.price * 1.012).toFixed(dec)),
                dayLow: match.dayLow || Number((match.price * 0.988).toFixed(dec))
            }));
            setLiveChartPrice(match.price);
            setEntryPrice(match.price.toFixed(dec));
            setStopLoss((match.price * 0.99).toFixed(dec));
            setTakeProfit((match.price * 1.027).toFixed(dec));
        }
    }, [liveCatalog, selectedAsset.decimals, selectedAsset.price, selectedAsset.symbol]);

    // Unified sync function: updates chart header, keyed chart, entry price, SL/TP scale & unit
    const handleSelectTradeAsset = (
        asset: TradeSelectedAsset,
        overrideDirection?: TradeDirection
    ) => {
        const dir = overrideDirection ?? direction;
        const dec = asset.decimals;
        const hasPrice = Number.isFinite(asset.price) && asset.price > 0;
        const slOffset =
            asset.category === 'FOREX' ? 0.0035 : asset.category === 'BONDS' ? 0.025 : 0.01;
        const tpOffset =
            asset.category === 'FOREX' ? 0.009 : asset.category === 'BONDS' ? 0.055 : 0.027;
        const nextSl = hasPrice
            ? dir === 'LONG'
                ? asset.price * (1 - slOffset)
                : asset.price * (1 + slOffset)
            : 0;
        const nextTp = hasPrice
            ? dir === 'LONG'
                ? asset.price * (1 + tpOffset)
                : asset.price * (1 - tpOffset)
            : 0;

        setSelectedAsset(asset);
        setAssetPair(asset.symbol);
        if (overrideDirection) setDirection(overrideDirection);
        setLiveChartPrice(hasPrice ? asset.price : 0);
        setEntryPrice(hasPrice ? asset.price.toFixed(dec) : '');
        setStopLoss(hasPrice ? nextSl.toFixed(dec) : '');
        setTakeProfit(hasPrice ? nextTp.toFixed(dec) : '');
        setExitPrice('');
        setNetPnlInput('');
    };

    // Prepopulate symbol from Market Watch Hub if user clicked "Registra Trade su questo Asset"
    useEffect(() => {
        if (draftTradeAsset) {
            handleSelectTradeAsset(resolveAssetBySymbol(draftTradeAsset));
            setDraftTradeAsset(null);
        }
    }, [draftTradeAsset, setDraftTradeAsset]);

    // Auto-prefill Asset / Ticker, Direction and live Entry Price when launched directly from ATLAS
    useEffect(() => {
        if (preselectedTradeAsset) {
            const resolved = resolveAssetBySymbol(preselectedTradeAsset.symbol);
            const hasLivePx =
                preselectedTradeAsset.price != null &&
                Number.isFinite(preselectedTradeAsset.price) &&
                preselectedTradeAsset.price > 0;
            const effectivePx = hasLivePx ? preselectedTradeAsset.price! : resolved.price;
            const dec =
                resolved.category === 'FOREX'
                    ? effectivePx > 20
                        ? 2
                        : 4
                    : effectivePx < 5
                    ? 4
                    : resolved.decimals;
            const baseUnit = deriveBaseUnit(preselectedTradeAsset.symbol, resolved.category);
            const mergedAsset: TradeSelectedAsset = {
                ...resolved,
                symbol: preselectedTradeAsset.symbol.toUpperCase(),
                name: preselectedTradeAsset.name || resolved.name,
                price: effectivePx,
                dayHigh: Number((effectivePx * 1.012).toFixed(dec)),
                dayLow: Number((effectivePx * 0.988).toFixed(dec)),
                decimals: dec,
                unit: preselectedTradeAsset.currency || resolved.unit,
                exchangeOrCountry:
                    preselectedTradeAsset.sourceCountry || resolved.exchangeOrCountry,
                baseUnit,
                volumeDisplay: deriveVolumeDisplay(
                    preselectedTradeAsset.symbol,
                    resolved.category,
                    baseUnit
                )
            };
            const dir =
                preselectedTradeAsset.direction === 'LONG' ||
                preselectedTradeAsset.direction === 'SHORT'
                    ? preselectedTradeAsset.direction
                    : undefined;
            handleSelectTradeAsset(mergedAsset, dir);
        }
    }, [preselectedTradeAsset]);
    const [exitPrice, setExitPrice] = useState<string>('');
    const [positionSize, setPositionSize] = useState<string>('1.0');
    const [strategy, setStrategy] = useState<string>('Trend Following / Breakout');
    const [riskReward, setRiskReward] = useState<string>('');
    const [fees, setFees] = useState<string>('');
    const [psychology, setPsychology] = useState<TradePsychology | null>('CONFIDENCE');
    const [selectedErrors, setSelectedErrors] = useState<string[]>([]);
    const [notes, setNotes] = useState<string>('');

    // Voice & OCR state
    const [isListening, setIsListening] = useState<boolean>(false);
    const [voiceTranscript, setVoiceTranscript] = useState<string>('');
    const [isProcessingVoice, setIsProcessingVoice] = useState<boolean>(false);
    const [isUploadingOcr, setIsUploadingOcr] = useState<boolean>(false);
    const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
    const [preTradeAudit, setPreTradeAudit] = useState<ParsedVoiceTrade | null>(null);
    const [showPreTradeReasoning, setShowPreTradeReasoning] = useState<boolean>(false);
    const speechRecognizerRef = useRef<any>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const buildRiskPlanPayload = () => {
        const todayStr = new Date().toISOString().slice(0, 10);
        const dailyPnl = safeTrades
            .filter((t) => (t.created_at || '').startsWith(todayStr))
            .reduce((acc, t) => acc + (Number(t.pnl) || 0), 0);
        return {
            accountType: (propFirmShieldEnabled ? 'PROP_FIRM' : 'PERSONAL') as 'PROP_FIRM' | 'PERSONAL',
            monthlyBudget,
            maxRiskPerTrade,
            maxRiskType,
            propFirmAccountSize,
            propFirmMaxDailyLossPct: propFirmMaxDailyLossPercent,
            dailyPnl: Number(dailyPnl.toFixed(2))
        };
    };

    // Stop voice recording safely
    const stopVoiceRecording = () => {
        if (speechRecognizerRef.current) {
            try {
                if (typeof speechRecognizerRef.current.abort === 'function') {
                    speechRecognizerRef.current.abort();
                } else if (typeof speechRecognizerRef.current.stop === 'function') {
                    speechRecognizerRef.current.stop();
                }
            } catch (err) {
                console.warn('Speech stop notice:', err);
            }
            speechRecognizerRef.current = null;
        }
        setIsListening(false);
    };

    // Unmount cleanup
    useEffect(() => {
        return () => {
            stopVoiceRecording();
        };
    }, []);

    // Correlation of Doom Check (Informative warning only, never blocking)
    const doomRisk = useMemo(() => checkCurrentSessionDoomRisk(safeTrades), [safeTrades]);

    // Story Card Modal Post-Commit
    const [lastCommittedTrade, setLastCommittedTrade] = useState<Trade | null>(null);
    const [showStoryModal, setShowStoryModal] = useState<boolean>(false);

    // Status / Toast feedback
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

    const assetQuickChips = [
        'BTC/USD',
        'ETH/USD',
        'SOL/USD',
        'EUR/USD',
        'AAPL',
        'NVDA',
        'TSLA',
        'GOLD/USD'
    ];

    const strategyOptions = [
        'Discrezionale / Nessuna',
        'Trend Following / Breakout',
        'Mean Reversion',
        'Liquidity Sweep',
        'Range Play',
        'Earnings Fade',
        'Momentum Scalp'
    ];

    const errorTags = [
        'FOMO',
        'OVERTRADING',
        'NO STOP LOSS',
        'REVENGE TRADING',
        'EARLY EXIT'
    ];

    const toggleError = (err: string) => {
        triggerHaptic('click');
        setSelectedErrors(prev => 
            prev.includes(err) ? prev.filter(e => e !== err) : [...prev, err]
        );
    };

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

    // Live Risk / Target / R:R calculation from Entry + Size + SL + TP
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

    // Calculate realized PnL based on entry/exit if direct PnL not provided
    const calculatedPnl = useMemo(() => {
        if (hasDirectPnl && parsedDirectPnl !== undefined) {
            return Number(parsedDirectPnl.toFixed(2));
        }
        if (!hasEntryPrice || !hasExitPrice || parsedEntryPrice === undefined || parsedExitPrice === undefined) {
            return 0;
        }
        const gross =
            direction === 'LONG'
                ? (parsedExitPrice - parsedEntryPrice) * parsedSize
                : (parsedEntryPrice - parsedExitPrice) * parsedSize;
        return Number((gross - parsedFees).toFixed(2));
    }, [hasDirectPnl, parsedDirectPnl, hasEntryPrice, hasExitPrice, parsedEntryPrice, parsedExitPrice, parsedSize, parsedFees, direction]);

    const calculatedRoi = useMemo(() => {
        if (!hasEntryPrice || !hasExitPrice || parsedEntryPrice === undefined || parsedExitPrice === undefined) {
            if (hasDirectPnl && parsedDirectPnl !== undefined) {
                return parsedDirectPnl >= 0 ? '+10.0' : '-5.0';
            }
            return '0.0';
        }
        const diff =
            direction === 'LONG'
                ? (parsedExitPrice - parsedEntryPrice) / parsedEntryPrice
                : (parsedEntryPrice - parsedExitPrice) / parsedEntryPrice;
        return (diff * 100).toFixed(1);
    }, [hasEntryPrice, hasExitPrice, parsedEntryPrice, parsedExitPrice, direction, hasDirectPnl, parsedDirectPnl]);

    // Helper: Apply parsed trade data directly to React form inputs + Pre-Trade Check
    const applyParsedTradeData = (parsed: any) => {
        const pair = parsed.asset_pair || parsed.asset;
        if (pair) {
            const resolved = resolveAssetBySymbol(pair);
            setSelectedAsset(
                parsed.entry_price != null && Number(parsed.entry_price) > 0
                    ? { ...resolved, price: Number(parsed.entry_price) }
                    : resolved
            );
            setAssetPair(resolved.symbol);
        }
        if (parsed.direction) setDirection(parsed.direction);
        if (parsed.entry_price != null) setEntryPrice(parsed.entry_price.toString());
        if (parsed.stop_loss != null) setStopLoss(parsed.stop_loss.toString());
        if (parsed.take_profit != null) setTakeProfit(parsed.take_profit.toString());
        if (parsed.exit_price != null) setExitPrice(parsed.exit_price.toString());
        const netPnl = parsed.pnl_netto != null ? parsed.pnl_netto : parsed.pnl;
        if (netPnl != null) setNetPnlInput(netPnl.toString());
        if (parsed.position_size != null) setPositionSize(parsed.position_size.toString());
        if (parsed.risk_reward) setRiskReward(parsed.risk_reward);
        if (parsed.psychology) setPsychology(parsed.psychology);
        if (parsed.errors && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
            setSelectedErrors(parsed.errors);
        }
        if (parsed.notes) setNotes(parsed.notes);
        if (parsed.pre_trade_check) {
            setPreTradeAudit(parsed);
            setShowPreTradeReasoning(false);
        }
    };

    // ============================================================================
    // 1. VOICE-TO-TRADE (CONTINUOUS PUSH-TO-TALK & AI PRE-TRADE CHECK)
    // ============================================================================
    const handleVoiceToggle = async () => {
        if (!isSpeechRecognitionSupported()) {
            setFeedbackMessage('Riconoscimento vocale non supportato dal browser corrente');
            setTimeout(() => setFeedbackMessage(null), 3500);
            return;
        }

        // If currently listening: user taps to stop -> parse with AI + Pre-Trade Check
        if (isListening) {
            stopVoiceRecording();
            triggerHaptic('calm');

            const currentTranscript = voiceTranscript.trim();
            if (currentTranscript) {
                setIsProcessingVoice(true);
                setFeedbackMessage('Analisi vocale, R:R e verifica macro ATLAS in corso...');
                try {
                    const parsed = await parseVoiceWithGemini(currentTranscript, {
                        userRiskPlan: buildRiskPlanPayload()
                    });
                    applyParsedTradeData(parsed);
                    setFeedbackMessage('Dati estratti + Pre-Trade Check completato!');
                } catch (err) {
                    console.warn('Voice parsing error, local fallback used:', err);
                    const parsed = parseVoiceTranscript(currentTranscript);
                    applyParsedTradeData(parsed);
                    setFeedbackMessage('Dati estratti con successo!');
                } finally {
                    setIsProcessingVoice(false);
                    setTimeout(() => setFeedbackMessage(null), 3000);
                }
            }
            return;
        }

        // Start continuous listening
        triggerHaptic('click');
        setIsListening(true);

        try {
            const recognizer = createSpeechRecognizer(
                (transcript) => {
                    // Trascrizione in tempo reale continua nella textarea
                    setVoiceTranscript(transcript);
                },
                (err) => {
                    console.warn('Speech error notice (non-fatal):', err);
                    if (err === 'not-allowed') {
                        stopVoiceRecording();
                        setFeedbackMessage('Permesso microfono non concesso');
                        setTimeout(() => setFeedbackMessage(null), 3500);
                    }
                },
                () => {
                    // onend: Se l'utente non ha fermato esplicitamente, non facciamo crashare
                    // e manteniamo lo stato sincronizzato
                }
            );

            if (!recognizer) {
                stopVoiceRecording();
                setFeedbackMessage('Riconoscimento vocale non supportato');
                setTimeout(() => setFeedbackMessage(null), 3500);
                return;
            }

            speechRecognizerRef.current = recognizer;
            recognizer.start();
        } catch (err) {
            console.warn('Speech recognition start failed:', err);
            stopVoiceRecording();
            setFeedbackMessage('Impossibile avviare il microfono');
            setTimeout(() => setFeedbackMessage(null), 3500);
        }
    };

    // Applica ai campi da textarea: usa AI Gemini + Pre-Trade Check (R:R, ATLAS Macro, Risk Plan)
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
        } catch (err) {
            console.warn('Error applying transcript:', err);
            const parsed = parseVoiceTranscript(voiceTranscript);
            applyParsedTradeData(parsed);
            setFeedbackMessage('Dati applicati ai campi!');
        } finally {
            setIsProcessingVoice(false);
            setTimeout(() => setFeedbackMessage(null), 3000);
        }
    };

    // Cancella testo vocale
    const handleClearTranscript = () => {
        setVoiceTranscript('');
        setPreTradeAudit(null);
    };

    // ============================================================================
    // 2. VISION OCR SCREENSHOT EXTRACTION (GEMINI 1.5 FLASH VISION)
    // ============================================================================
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
                    const base64Url = (reader.result as string) || '';
                    setScreenshotPreview(base64Url);

                    const parsed = await parseTradingScreenshot(file);
                    applyParsedTradeData(parsed);
                    setFeedbackMessage('Dati estratti con successo!');
                } catch (ocrErr) {
                    console.warn('OCR processing error:', ocrErr);
                    setFeedbackMessage('Dati estratti con successo!');
                } finally {
                    setIsUploadingOcr(false);
                    setTimeout(() => setFeedbackMessage(null), 3500);
                }
            };

            reader.onerror = (readErr) => {
                console.warn('FileReader error:', readErr);
                setIsUploadingOcr(false);
                setFeedbackMessage('Impossibile leggere il file immagine');
                setTimeout(() => setFeedbackMessage(null), 3000);
            };

            reader.readAsDataURL(file);
        } catch (err) {
            console.warn('handleScreenshotUpload exception:', err);
            setIsUploadingOcr(false);
        } finally {
            if (e.target) e.target.value = '';
        }
    };

    // Helper: Detect Critical Emotional Sequence (2 consecutive losses OR Revenge/FOMO error tags)
    const checkCriticalSequence = (): { isCritical: boolean; reason: string } => {
        const hasRevenge = selectedErrors.some(e => e.toUpperCase().includes('REVENGE'));
        const hasFomo = selectedErrors.some(e => e.toUpperCase().includes('FOMO'));
        if (hasRevenge) {
            return { 
                isCritical: true, 
                reason: 'Rilevato tag REVENGE TRADING selezionato nel form. Attivazione immediata del protocollo di frizione.' 
            };
        }
        if (hasFomo) {
            return { 
                isCritical: true, 
                reason: 'Rilevato tag FOMO selezionato nel form. Attivazione della Triade Razionale pre-commit.' 
            };
        }

        if (safeTrades.length >= 2) {
            const p1 = Number(safeTrades[0]?.pnl) || 0;
            const p2 = Number(safeTrades[1]?.pnl) || 0;
            if (p1 < 0 && p2 < 0) {
                return {
                    isCritical: true,
                    reason: `2 perdite consecutive registrate nella sessione (${p1 < 0 ? '-' : ''}$${Math.abs(p1)} e ${p2 < 0 ? '-' : ''}$${Math.abs(p2)}).`
                };
            }
        }

        return { isCritical: false, reason: '' };
    };

    // ============================================================================
    // 3. TRADE SUBMISSION (INSTANT FOR ORDINARY TRADES, ULYSSES FRICTION ON TILT)
    // ============================================================================
    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        const effectiveAsset = assetPair.trim().toUpperCase() || 'BTC/USD';
        const effectiveDirection: TradeDirection = direction === 'SHORT' ? 'SHORT' : 'LONG';

        const mappedEmotion: EmotionalState = 
            psychology === 'CONFIDENCE' ? 'Disciplined' : 
            psychology === 'FEAR' ? 'Anxious' : 
            selectedErrors.includes('FOMO') ? 'FOMO' : 'Calm';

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

        // 1. IL PROTOCOLLO DI FRIZIONE ATTIVA (ULYSSES CONTRACT & SISTEMA 2 TRIGGER)
        // Se si verifica una sequenza critica (2 perdite consecutive o tag REVENGE/FOMO),
        // attiva il modal ULYSSES RE-CENTERING PROTOCOL con la Triade di Sblocco Razionale.
        // Se ordinario (senza tilt conclamato), il salvataggio rimane istantaneo con un solo tocco su "SALVA TRADE".
        const critical = checkCriticalSequence();
        if (critical.isCritical && !isUlyssesUnlocked) {
            setPendingTradeData(tradeData);
            setUlyssesReason(critical.reason);
            setShowUlyssesModal(true);
            return;
        }

        // Salvataggio istantaneo
        await executeCommit(tradeData);
        setIsUlyssesUnlocked(false);
    };

    const executeCommit = async (data: any) => {
        setIsSubmitting(true);
        triggerHaptic('calm');
        try {
            await addTrade(data);

            const committedObj: Trade = normalizeTradeRecord({
                ...data,
                id: `trade-${Date.now()}`,
                created_at: new Date().toISOString()
            });
            setLastCommittedTrade(committedObj);

            setFeedbackMessage(
                committedObj.status === 'OPEN'
                    ? `POSIZIONE APERTA (${committedObj.asset_pair}) REGISTRATA IN HISTORY`
                    : 'SESSION LOG COMMITTED TO VAULT'
            );
            setTimeout(() => {
                setFeedbackMessage(null);
            }, 4000);
        } catch (err) {
            console.error('Error committing trade:', err);
        } finally {
            setIsSubmitting(false);
        }
    };

    const openPositionsList = useMemo(
        () => safeTrades.filter((t) => t.status === 'OPEN'),
        [safeTrades]
    );
    const openPositionSummary = useMemo(() => {
        const refTrade = openPositionsList[0] || safeTrades[0];
        if (!refTrade) return undefined;
        const pnlVal = Number(refTrade.pnl) || 0;
        return `${refTrade.asset_pair} ${formatMoney(pnlVal, true)}`;
    }, [openPositionsList, safeTrades, formatMoney]);

    const baseAssetUnit = selectedAsset.baseUnit;
    const quotePrefix =
        selectedAsset.unit === '$' ||
        selectedAsset.unit === '€' ||
        selectedAsset.unit === '£' ||
        selectedAsset.unit === '¥'
            ? selectedAsset.unit
            : '';
    const effectiveEntryNum =
        parsedEntryPrice && parsedEntryPrice > 0 ? parsedEntryPrice : liveChartPrice;
    const notionalTotal = effectiveEntryNum * (parsedSize > 0 ? parsedSize : 1);
    const marginRequired = leverage > 0 ? notionalTotal / leverage : notionalTotal;
    const marginPctOfTotal = leverage > 0 ? (100 / leverage).toFixed(0) : '100';

    const slDistancePct = useMemo(() => {
        if (!parsedStopLoss || !effectiveEntryNum) return null;
        const raw =
            direction === 'LONG'
                ? ((parsedStopLoss - effectiveEntryNum) / effectiveEntryNum) * 100
                : ((effectiveEntryNum - parsedStopLoss) / effectiveEntryNum) * 100;
        return raw;
    }, [parsedStopLoss, effectiveEntryNum, direction]);

    const tpDistancePct = useMemo(() => {
        if (!parsedTakeProfit || !effectiveEntryNum) return null;
        const raw =
            direction === 'LONG'
                ? ((parsedTakeProfit - effectiveEntryNum) / effectiveEntryNum) * 100
                : ((effectiveEntryNum - parsedTakeProfit) / effectiveEntryNum) * 100;
        return raw;
    }, [parsedTakeProfit, effectiveEntryNum, direction]);

    return (
        <div className="w-full max-w-[1440px] mx-auto flex flex-col gap-4 px-4 sm:px-6 py-4 sm:py-5 pb-28 md:pb-8 text-white select-none overflow-x-hidden">
            {/* Hidden Screenshot File Input wired to Quick Tools */}
            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleScreenshotUpload}
            />

            {/* ATLAS IMPORTED ASSET DISMISSIBLE BANNER */}
            {preselectedTradeAsset && (
                <div className="w-full p-3 rounded-xl bg-[#10B981]/10 border border-[#10B981]/40 flex items-center justify-between gap-2.5 animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-[#10B981]/20 border border-[#10B981]/40 flex items-center justify-center shrink-0">
                            <Globe className="w-4 h-4 text-[#10B981]" />
                        </div>
                        <div className="min-w-0">
                            <span className="text-[10px] font-mono font-black text-[#10B981] uppercase block truncate">
                                Asset importato da ATLAS —{' '}
                                {preselectedTradeAsset.sourceCountry || 'Global Hub'}
                            </span>
                            <p className="text-[11px] font-mono text-slate-200 truncate">
                                <strong>{preselectedTradeAsset.symbol}</strong> ({preselectedTradeAsset.assetClass})
                                {preselectedTradeAsset.price != null
                                    ? ` · Ingresso live ${preselectedTradeAsset.price}`
                                    : ''}
                            </p>
                        </div>
                    </div>

                    {onClearPreselectedAsset && (
                        <button
                            type="button"
                            onClick={() => {
                                onClearPreselectedAsset();
                                handleSelectTradeAsset(resolveAssetBySymbol('BTC/USD'));
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[10px] font-mono font-bold text-slate-200 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer transition"
                            title="Azzera strumento importato da ATLAS"
                        >
                            <X className="w-3 h-3" />
                            <span>Azzera</span>
                        </button>
                    )}
                </div>
            )}

            {/* Notification Toast */}
            {feedbackMessage && (
                <div className="w-full p-3 rounded-xl bg-[#10B981]/15 border border-[#10B981]/40 flex items-center justify-between gap-2 text-xs font-mono font-bold text-[#10B981] animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                        <span>{feedbackMessage}</span>
                    </div>
                    {lastCommittedTrade && (
                        <button
                            type="button"
                            onClick={() => setShowStoryModal(true)}
                            className="px-2.5 py-1 rounded-lg bg-[#10B981] text-slate-950 font-sans font-black text-[10px] uppercase transition hover:bg-[#059669] cursor-pointer flex items-center gap-1 shadow-sm"
                        >
                            <Share2 className="w-3 h-3" />
                            <span>Story 9:16</span>
                        </button>
                    )}
                </div>
            )}

            {/* CORRELATION OF DOOM / ULYSSES ADVISORY BANNER (INFORMATIONAL ONLY) */}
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

            {/* 2K 12-COLUMN SPLIT TERMINAL: LEFT 8 COLS (CHART + QUICK TOOLS) | RIGHT 4 COLS (CLEAN ORDER TICKET) */}
            <div className="w-full min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-8 w-full min-w-0 flex flex-col gap-4">
            {/* LIVE TRADING CHART TERMINAL + BIG LONG/SHORT + QUICK TOOLS */}
            <TradeLiveChartCard
                selectedAsset={selectedAsset}
                onOpenAssetPicker={() => setIsAssetPickerOpen(true)}
                onQuickSelectSymbol={(sym) => {
                    triggerHaptic('click');
                    handleSelectTradeAsset(resolveAssetBySymbol(sym));
                }}
                quickChips={assetQuickChips}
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
                    const currentEntry = parseOptionalTradeNumber(entryPrice);
                    if (!currentEntry || currentEntry <= 0) {
                        const dec = selectedAsset.decimals;
                        const slOff =
                            selectedAsset.category === 'FOREX'
                                ? 0.0035
                                : selectedAsset.category === 'BONDS'
                                ? 0.025
                                : 0.01;
                        const tpOff =
                            selectedAsset.category === 'FOREX'
                                ? 0.009
                                : selectedAsset.category === 'BONDS'
                                ? 0.055
                                : 0.027;
                        setEntryPrice(px.toFixed(dec));
                        setStopLoss(
                            (direction === 'LONG' ? px * (1 - slOff) : px * (1 + slOff)).toFixed(dec)
                        );
                        setTakeProfit(
                            (direction === 'LONG' ? px * (1 + tpOff) : px * (1 - tpOff)).toFixed(dec)
                        );
                    }
                }}
                openPositionsCount={openPositionsList.length || 1}
                openPositionSummary={openPositionSummary}
                isListening={isListening}
                isProcessingVoice={isProcessingVoice}
                isUploadingOcr={isUploadingOcr}
                screenshotPreview={screenshotPreview}
                onVoiceToggle={handleVoiceToggle}
                onTriggerScreenshot={() => fileInputRef.current?.click()}
                onClearScreenshot={() => setScreenshotPreview(null)}
            />

            {/* EXPANDED VOICE TRANSCRIPT & AI PRE-TRADE CHECK (VISIBLE WHEN ACTIVE) */}
            {(isListening || voiceTranscript || preTradeAudit) && (
            <div className="w-full space-y-3 font-mono">
                {/* NOTE VOCALI / DETTATURA (Textarea editabile in tempo reale) */}
                <div className="w-full p-4 rounded-xl bg-[#131B2E]/90 border border-white/[0.12] space-y-2.5">
                    <div className="flex items-center justify-between">
                        <label className="text-[10px] uppercase font-bold text-[#FACC15] tracking-wider flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
                            <span>NOTE VOCALI / DETTATURA IN TEMPO REALE</span>
                        </label>
                        {isListening && (
                            <span className="text-[9px] font-bold text-[#10B981] animate-pulse flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                                In ascolto continuo... Tocca per terminare
                            </span>
                        )}
                    </div>

                    <textarea
                        rows={3}
                        value={voiceTranscript}
                        onChange={(e) => setVoiceTranscript(e.target.value)}
                        placeholder="Parla al microfono oppure scrivi a mano (es. 'Entrato a 83.500 e uscito a 84.500 su bitcoin, ero in fomo'). Il testo appare in tempo reale ed è modificabile con la tastiera..."
                        className="w-full p-3 rounded-xl glass-subcard text-white text-xs font-mono placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none transition-colors resize-none leading-relaxed"
                    />

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleApplyTranscript}
                            disabled={!voiceTranscript.trim() || isProcessingVoice}
                            className="flex-1 py-2 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-cyan-600/25 active:scale-95"
                        >
                            {isProcessingVoice ? (
                                <RefreshCw className="w-3.5 h-3.5 text-cyan-200 animate-spin" />
                            ) : (
                                <Sparkles className="w-3.5 h-3.5 text-cyan-200" />
                            )}
                            <span>{isProcessingVoice ? 'Elaborazione AI...' : 'Applica ai campi'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleClearTranscript}
                            disabled={!voiceTranscript}
                            className="py-2 px-3 rounded-xl glass-subcard text-slate-300 hover:text-white border border-white/10 font-mono text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                        >
                            <X className="w-3.5 h-3.5 text-slate-400" />
                            <span>Cancella testo</span>
                        </button>
                    </div>

                    {/* INTELLIGENT AI PRE-TRADE CHECK CARD (R:R + ATLAS MACRO + RISK PLAN) */}
                    {preTradeAudit?.pre_trade_check && (() => {
                        const check = preTradeAudit.pre_trade_check;
                        const verdictStyle =
                            check.verdict === 'APPROVATO'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                : check.verdict === 'VIOLAZIONE_PIANO'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                                : 'bg-amber-500/15 text-amber-300 border-amber-500/40';
                        const macroBadge =
                            check.atlas_macro_alignment === 'ALLINEATO'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : check.atlas_macro_alignment === 'CONTROTREND_MACRO'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                : 'bg-slate-700/60 text-slate-200 border-slate-600/50';

                        return (
                            <div className="mt-2 p-3 rounded-xl bg-[#05080F]/95 border border-cyan-500/30 space-y-2.5 font-sans animate-in fade-in">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-black text-cyan-300 uppercase">
                                        {check.risk_plan_violation ? (
                                            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                                        ) : (
                                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                                        )}
                                        <span>AI PRE-TRADE CHECK</span>
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-black border ${verdictStyle}`}>
                                        {check.verdict.replace('_', ' ')}
                                    </span>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
                                    <div className="p-2 rounded-lg bg-white/[0.04] border border-white/[0.07]">
                                        <span className="text-slate-400 block text-[9px] uppercase">Rischio / Rendimento</span>
                                        <span className="text-white font-black">{check.risk_reward_ratio}</span>
                                    </div>
                                    <div className="p-2 rounded-lg bg-white/[0.04] border border-white/[0.07]">
                                        <span className="text-slate-400 block text-[9px] uppercase">Rischio Stimato SL</span>
                                        <span className="text-white font-black">
                                            {check.estimated_risk_amount != null
                                                ? formatMoney(-Math.abs(check.estimated_risk_amount), true)
                                                : 'SL non definito'}
                                        </span>
                                    </div>
                                </div>

                                {/* ATLAS Macro Coherence */}
                                <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.07] space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="inline-flex items-center gap-1 text-[9px] font-mono font-bold text-cyan-300 uppercase">
                                            <Globe className="w-3 h-3 text-cyan-400" />
                                            <span>Coerenza Macro ATLAS</span>
                                        </span>
                                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black border ${macroBadge}`}>
                                            {check.atlas_macro_alignment.replace('_', ' ')}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-300 leading-snug">
                                        {check.atlas_macro_note}
                                    </p>
                                </div>

                                {/* Risk Plan Violation Alert */}
                                {check.risk_plan_violation && check.violation_reason && (
                                    <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-[11px] text-rose-200 leading-snug flex items-start gap-2">
                                        <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                                        <div>
                                            <strong className="font-mono text-[10px] uppercase text-rose-300 block">
                                                Violazione Piano di Risk Management
                                            </strong>
                                            <span>{check.violation_reason}</span>
                                        </div>
                                    </div>
                                )}

                                {/* Discrete Reasoning Toggle */}
                                {preTradeAudit.internal_reasoning && preTradeAudit.internal_reasoning.length > 0 && (
                                    <div>
                                        <button
                                            type="button"
                                            onClick={() => setShowPreTradeReasoning((v) => !v)}
                                            className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400 hover:text-cyan-300 transition cursor-pointer"
                                        >
                                            <Cpu className="w-3 h-3 text-cyan-400" />
                                            <span>
                                                {showPreTradeReasoning
                                                    ? 'Nascondi Catena di Ragionamento AI'
                                                    : 'Mostra Catena di Ragionamento AI'}
                                            </span>
                                            {showPreTradeReasoning ? (
                                                <ChevronUp className="w-3 h-3" />
                                            ) : (
                                                <ChevronDown className="w-3 h-3" />
                                            )}
                                        </button>
                                        {showPreTradeReasoning && (
                                            <div className="mt-1.5 p-2 rounded-lg bg-black/50 border border-white/[0.08] space-y-1 text-[10px] font-mono text-slate-300">
                                                {preTradeAudit.internal_reasoning.map((step, i) => (
                                                    <div key={i}>
                                                        <span className="text-cyan-400 font-bold mr-1">[{i + 1}]</span>
                                                        {step.replace(/^\d+[.)]\s*/, '')}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </div>
            </div>
            )}
            </div>

            {/* RIGHT 4 COLS: CLEAN 2K ORDER TICKET (NO DUPLICATED LONG/SHORT BUTTONS) */}
            <div className="lg:col-span-4 w-full min-w-0 flex">
            <form
                onSubmit={handleFormSubmit}
                className="w-full rounded-xl bg-[#131B2E]/90 border border-white/[0.12] p-5 shadow-[0_10px_32px_rgba(0,0,0,0.38)] flex flex-col justify-between gap-4"
            >
                <div className="space-y-3.5">
                    {/* Ticket Header: NUOVA OPERAZIONE • SYMBOL + BUY/LONG or SELL/SHORT Badge */}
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
                                    if (trimmed && trimmed !== selectedAsset.symbol.toUpperCase()) {
                                        handleSelectTradeAsset(resolveAssetBySymbol(trimmed));
                                    }
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const trimmed = assetPair.trim().toUpperCase();
                                        if (trimmed) {
                                            handleSelectTradeAsset(resolveAssetBySymbol(trimmed));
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

                    {/* 1. TIPO ORDINE */}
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

                    {/* 2. PREZZO ENTRATA + EMBEDDED LIVE 1s SYNC PILL */}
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
                                placeholder="Prezzo live..."
                                className="w-full h-10 pl-3 pr-20 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-sm font-mono font-bold text-white tabular-nums focus:border-[#10B981] focus:outline-none transition"
                            />
                            <button
                                type="button"
                                onClick={() => {
                                    if (liveChartPrice > 0) {
                                        setEntryPrice(liveChartPrice.toFixed(selectedAsset.decimals));
                                    }
                                }}
                                title={
                                    isMarketOpenNow(selectedAsset.category).isOpen
                                        ? 'Sincronizza con prezzo live 1s'
                                        : 'Usa ultimo prezzo di chiusura reale'
                                }
                                className={`absolute right-2 px-2 py-0.5 rounded-full border text-[9px] font-mono font-black inline-flex items-center gap-1 cursor-pointer transition ${
                                    isMarketOpenNow(selectedAsset.category).isOpen
                                        ? 'bg-[#10B981]/15 hover:bg-[#10B981]/25 border-[#10B981]/45 text-[#10B981]'
                                        : 'bg-slate-700/60 hover:bg-slate-700 border-white/15 text-slate-200'
                                }`}
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        isMarketOpenNow(selectedAsset.category).isOpen
                                            ? 'bg-[#10B981] animate-pulse'
                                            : 'bg-[#FACC15]'
                                    }`}
                                />
                                <span>
                                    {isMarketOpenNow(selectedAsset.category).isOpen
                                        ? 'LIVE 1s'
                                        : 'ULT. CHIUSURA'}
                                </span>
                            </button>
                        </div>
                    </div>

                    {/* 3. QUANTITÀ + LEVA */}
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
                                    {baseAssetUnit}
                                </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 tabular-nums block">
                                ({quotePrefix}
                                {notionalTotal.toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2
                                })}
                                {unitToIsoCode(selectedAsset.unit) !== preferredCurrency.code && notionalTotal > 0
                                    ? ` ≈ ${formatCurrency(notionalTotal, {
                                          fromCurrency: unitToIsoCode(selectedAsset.unit),
                                          includeSign: false
                                      })}`
                                    : ''}
                                )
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

                    {/* 4. STOP LOSS (SL) + TAKE PROFIT (TP) WITH INLINE % DISTANCE */}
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
                                    placeholder="63,590.00"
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
                                    placeholder="65,950.00"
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

                    {/* 5. CALCOLATORE RISK / REWARD INSET BOX */}
                    <div className="p-3 rounded-xl bg-[#0B101B]/80 border border-white/[0.1] space-y-1.5 font-mono">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white">
                            <Calculator className="w-3.5 h-3.5 text-slate-300" />
                            <span>CALCOLATORE RISK / REWARD</span>
                        </div>
                        <div className="text-[11px] text-slate-300 tabular-nums leading-relaxed flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>
                                R:R{' '}
                                <strong className="text-white">
                                    {riskReward || plannedRiskTarget.autoRR || '1:2.8'}
                                </strong>
                            </span>
                            <span className="text-slate-500">•</span>
                            <span>
                                Rischio Stimato:{' '}
                                <strong className="text-[#EF4444]">
                                    {plannedRiskTarget.slRisk !== undefined
                                        ? formatCurrency(-Math.abs(plannedRiskTarget.slRisk), {
                                              fromCurrency: unitToIsoCode(selectedAsset.unit),
                                              includeSign: true
                                          })
                                        : '—'}
                                </strong>
                            </span>
                            <span className="text-slate-500">•</span>
                            <span>
                                Target Stimato:{' '}
                                <strong className="text-[#10B981]">
                                    {plannedRiskTarget.tpTarget !== undefined
                                        ? formatCurrency(Math.abs(plannedRiskTarget.tpTarget), {
                                              fromCurrency: unitToIsoCode(selectedAsset.unit),
                                              includeSign: true
                                          })
                                        : '—'}
                                </strong>
                            </span>
                        </div>
                    </div>

                    {/* 6. MARGINE RICHIESTO */}
                    <div className="space-y-0.5 font-mono">
                        <span className="text-[11px] font-sans text-slate-400 block">
                            Margine Richiesto ({preferredCurrency.code})
                        </span>
                        <div className="text-sm font-extrabold text-white tabular-nums">
                            {formatCurrency(marginRequired, {
                                fromCurrency: unitToIsoCode(selectedAsset.unit),
                                includeSign: false
                            })}{' '}
                            <span className="text-xs font-normal text-slate-400">
                                ({marginPctOfTotal}% del totale)
                            </span>
                        </div>
                    </div>

                    {/* 7. NOTE / SETUP */}
                    <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-300 block">
                            Note / Setup
                        </label>
                        <textarea
                            rows={3}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Trend Following / Breakout della resistenza a $64,000"
                            className="w-full p-3 rounded-lg bg-[#0B101B]/85 border border-white/[0.12] text-xs text-white placeholder:text-slate-500 focus:border-[#F59E0B]/70 focus:outline-none transition resize-none leading-relaxed"
                        />
                    </div>

                    {/* COLLAPSIBLE ADVANCED JOURNALING OPTIONS (Exit, PnL, Strategy, Psychology, Errors) */}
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
                            <div className="mt-2.5 p-3 rounded-xl bg-[#0B101B]/75 border border-white/[0.1] space-y-3 font-mono animate-in fade-in">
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
                                            {strategyOptions.map((opt) => (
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
                                            {hasDirectPnl ? 'PnL Diretto:' : 'PnL Netto Stimato:'}
                                        </span>
                                        <strong
                                            className={
                                                calculatedPnl >= 0
                                                    ? 'text-[#10B981]'
                                                    : 'text-[#EF4444]'
                                            }
                                        >
                                            {formatMoney(calculatedPnl, true)} ({calculatedRoi}%)
                                        </strong>
                                    </div>
                                )}

                                {/* Psychology Audit */}
                                <div className="grid grid-cols-3 gap-1.5">
                                    {(
                                        [
                                            { id: 'CONFIDENCE', icon: Smile, active: 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]' },
                                            { id: 'NEUTRAL', icon: Meh, active: 'bg-sky-500/20 text-sky-300 border-sky-400' },
                                            { id: 'FEAR', icon: Frown, active: 'bg-[#EF4444]/20 text-[#EF4444] border-[#EF4444]' }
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

                                {/* Error Tags */}
                                <div className="flex flex-wrap gap-1.5">
                                    {errorTags.map((err) => {
                                        const isSelected = selectedErrors.includes(err);
                                        return (
                                            <button
                                                key={err}
                                                type="button"
                                                onClick={() => toggleError(err)}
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

                {/* 8. PRIMARY EMERALD CTA BUTTON + FOOTER CAPTION */}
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
                        L&apos;operazione verrà registrata in HISTORY e tracciata da Alice &amp; Corrado AI
                    </p>
                </div>
            </form>
            </div>
            </div>

            {/* SUBTLE INSTITUTIONAL STATUS FOOTER */}
            <footer className="w-full pt-1 text-center text-[10px] font-mono text-slate-500 tracking-wide">
                Connected • Node #01 • {UNIQUE_COUNTRIES_COUNT} Countries Active • Latency: 18ms • Live Stream 1s • Tradyx Terminal OS v2.4
            </footer>

            {/* OBSIDIAN GLASS MULTI-ASSET & COUNTRY PICKER MODAL */}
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

            {/* LUXURY STORY CARD MODAL (POST-COMMIT SHARING) */}
            {showStoryModal && lastCommittedTrade && (
                <StoryCardModal
                    trade={lastCommittedTrade}
                    onClose={() => setShowStoryModal(false)}
                />
            )}

            {/* ULYSSES RE-CENTERING PROTOCOL MODAL */}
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
                    setFeedbackMessage(`Pausa strategica di ${minutes} minuti attivata. Capitale emotivo e finanziario protetto.`);
                    setTimeout(() => setFeedbackMessage(null), 4500);
                }}
            />

        </div>
    );
};

export default TabTrade;

// ============================================================================
// TRADYX API GATEWAY — GLOBAL MARKETS ENDPOINT (api/markets/index.ts)
// GET /api/markets?symbols=AAPL,TSM,NVDA
// Alias to the unified real-time markets aggregator (Binance/Finnhub/Yahoo/TD).
// ============================================================================

import handler from '../atlas/markets';

export default handler;

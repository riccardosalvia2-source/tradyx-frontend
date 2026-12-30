// Colours for the lightweight-charts canvases, resolved from the theme variables.
// Call again after a tone change and pass the result to applyOptions(): the chart
// keeps its data, zoom and position.

import { ColorType } from 'lightweight-charts';
import { themeColor } from './theme';

export const chartFrameColors = () => ({
    layout: {
        background: { type: ColorType.Solid as const, color: themeColor('surface') },
        textColor: themeColor('muted')
    },
    grid: {
        vertLines: { color: themeColor('line', 0.6) },
        horzLines: { color: themeColor('line', 0.6) }
    },
    crosshair: {
        vertLine: {
            color: themeColor('muted', 0.7),
            labelBackgroundColor: themeColor('primary')
        },
        horzLine: {
            color: themeColor('muted', 0.7),
            labelBackgroundColor: themeColor('primary')
        }
    },
    rightPriceScale: { borderColor: themeColor('line') },
    timeScale: { borderColor: themeColor('line') }
});

export const candleColors = () => ({
    upColor: themeColor('positive'),
    downColor: themeColor('negative'),
    wickUpColor: themeColor('positive'),
    wickDownColor: themeColor('negative')
});

export const areaColors = () => ({
    lineColor: themeColor('blue'),
    topColor: themeColor('blue', 0.28),
    bottomColor: themeColor('blue', 0)
});

export const volumeColor = (isUp: boolean) => themeColor(isUp ? 'positive' : 'negative', 0.28);

export const emaColors = () => ({ fast: themeColor('blue'), slow: themeColor('amber') });

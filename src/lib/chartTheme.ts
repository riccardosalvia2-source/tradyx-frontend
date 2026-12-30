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
        vertLines: { visible: false },
        horzLines: { color: themeColor('line') }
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
    wickDownColor: themeColor('negative'),
    priceLineColor: themeColor('primary')
});

export const areaColors = () => ({
    lineColor: themeColor('blue'),
    topColor: themeColor('blue', 0.28),
    bottomColor: themeColor('blue', 0),
    priceLineColor: themeColor('primary')
});

export const volumeColor = (isUp: boolean) => themeColor(isUp ? 'positive' : 'negative', 0.28);

export const emaColors = () => ({ fast: themeColor('blue'), slow: themeColor('amber') });

/** Italian numbers and dates on the axes, with the decimals of the asset */
export const chartLocalization = (decimals: number) => ({
    locale: 'it-IT',
    priceFormatter: (price: number) =>
        price.toLocaleString('it-IT', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
            useGrouping: true
        })
});

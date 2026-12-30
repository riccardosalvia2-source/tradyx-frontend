// Fast zoom for the lightweight-charts canvases (Trade and the Atlas order window).
// The library zooms at most 10% per wheel event and has no speed option, so a
// trackpad, which sends many tiny deltas, takes ages. We turn its wheel/pinch
// zoom off and drive the time scale ourselves. Horizontal wheel scroll, drag to
// pan and dragging the axes stay with the library.

import type { IChartApi } from 'lightweight-charts';

/** Zoom per wheel pixel: one mouse notch (100 px) changes the zoom by about 40%. */
const WHEEL_SPEED = 0.0035;
/** A trackpad pinch arrives as ctrl+wheel with much smaller deltas. */
const TRACKPAD_PINCH_SPEED = 0.02;
/** Finger pinch: above 1 the chart zooms more than the fingers move. */
const TOUCH_PINCH_POWER = 1.5;
/** Largest change from a single event, so a hard flick stays readable. */
const MAX_STEP = 0.5;
const MIN_VISIBLE_BARS = 8;
/** Empty space zooming out may leave after the last candle, as a share of the width. */
const MAX_RIGHT_GAP = 0.06;

/** Step of the + and - buttons: each press shows 40% fewer bars, or the reverse. */
export const ZOOM_BUTTON_FACTOR = 0.6;

/**
 * Multiplies the number of visible bars by `factor` (below 1 zooms in), keeping
 * the bar at `anchor` still. `anchor` goes from 0 (left edge) to 1 (right edge).
 */
export function zoomChart(chart: IChartApi, factor: number, anchor = 1): void {
    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    const width = ts.width();
    if (!range || width <= 0 || !Number.isFinite(factor) || factor <= 0) return;

    // Both ends of a logical range are bars, hence the +1
    const bars = range.to - range.from + 1;
    const maxBars = width / ts.options().minBarSpacing;
    // Never move against the gesture when already past a limit
    const next =
        factor < 1
            ? Math.min(bars, Math.max(MIN_VISIBLE_BARS, bars * factor))
            : Math.max(bars, Math.min(maxBars, bars * factor));
    if (Math.abs(next - bars) < 0.001) return;

    let from = range.from + (bars - next) * Math.min(1, Math.max(0, anchor));
    if (factor > 1) {
        // Zooming out must not open a big gap after the last candle
        const gap = ts.scrollPosition();
        const nextGap = gap + (from + next - 1 - range.to);
        from -= Math.max(0, nextGap - Math.max(gap, next * MAX_RIGHT_GAP));
    }
    ts.setVisibleLogicalRange({ from, to: from + next - 1 });
}

/** Attaches wheel, trackpad and finger zoom. Returns the cleanup function. */
export function attachFastZoom(chart: IChartApi, container: HTMLElement): () => void {
    chart.applyOptions({ handleScale: { mouseWheel: false, pinch: false } });

    const anchorAt = (clientX: number) =>
        (clientX - container.getBoundingClientRect().left) / Math.max(1, chart.timeScale().width());

    const onWheel = (e: WheelEvent) => {
        // Mostly horizontal: the library scrolls through time
        if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        e.preventDefault();
        e.stopPropagation();
        const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 120 : 1;
        const speed = e.ctrlKey ? TRACKPAD_PINCH_SPEED : WHEEL_SPEED;
        const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, e.deltaY * unit * speed));
        zoomChart(chart, Math.exp(step), anchorAt(e.clientX));
    };

    let lastDistance = 0;
    const distance = (t: TouchList) =>
        Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onTouchChange = (e: TouchEvent) => {
        lastDistance = e.touches.length === 2 ? distance(e.touches) : 0;
    };
    const onTouchMove = (e: TouchEvent) => {
        if (e.touches.length !== 2 || lastDistance <= 0) return;
        if (e.cancelable) e.preventDefault();
        const d = Math.max(1, distance(e.touches));
        const middle = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        zoomChart(chart, Math.pow(lastDistance / d, TOUCH_PINCH_POWER), anchorAt(middle));
        lastDistance = d;
    };

    // Safari on Mac reports a trackpad pinch with its own gesture events
    let lastScale = 1;
    const onGestureStart = (e: Event) => {
        e.preventDefault();
        lastScale = 1;
    };
    const onGestureChange = (e: Event) => {
        e.preventDefault();
        const { scale, clientX } = e as Event & { scale: number; clientX: number };
        if (!(scale > 0)) return;
        zoomChart(chart, Math.pow(lastScale / scale, TOUCH_PINCH_POWER), anchorAt(clientX));
        lastScale = scale;
    };

    // Capture phase: we run before the library's own listeners
    const active = { capture: true, passive: false };
    const passive = { capture: true, passive: true };
    const hasTouch = 'ontouchstart' in window;
    container.addEventListener('wheel', onWheel, active);
    container.addEventListener('touchstart', onTouchChange, passive);
    container.addEventListener('touchend', onTouchChange, passive);
    container.addEventListener('touchcancel', onTouchChange, passive);
    container.addEventListener('touchmove', onTouchMove, active);
    if (!hasTouch) {
        container.addEventListener('gesturestart', onGestureStart, active);
        container.addEventListener('gesturechange', onGestureChange, active);
    }

    return () => {
        container.removeEventListener('wheel', onWheel, true);
        container.removeEventListener('touchstart', onTouchChange, true);
        container.removeEventListener('touchend', onTouchChange, true);
        container.removeEventListener('touchcancel', onTouchChange, true);
        container.removeEventListener('touchmove', onTouchMove, true);
        container.removeEventListener('gesturestart', onGestureStart, true);
        container.removeEventListener('gesturechange', onGestureChange, true);
    };
}

import type { SearchFunnelData } from '../types';

export const TARGET_BOOKING_PERCENT = 8;
export const AVERAGE_BOOKING_VALUE = 450;

/** Totals for a set of funnel days, plus the gap to the target booking rate */
export function summarizeFunnel(days: SearchFunnelData[]) {
    const sum = (key: 'searches' | 'clicks' | 'conversions') => days.reduce((total, d) => total + d[key], 0);
    const searches = sum('searches');
    const clicks = sum('clicks');
    const conversions = sum('conversions');
    // Round the target up, or a small week below 8% would count as meeting it
    const bookingShortfall = Math.max(0, Math.ceil((searches * TARGET_BOOKING_PERCENT) / 100) - conversions);

    return {
        searches,
        clicks,
        conversions,
        // Rates are undefined, not 0, when nothing was searched
        clickRate: searches > 0 ? (clicks / searches) * 100 : undefined,
        bookingRate: searches > 0 ? (conversions / searches) * 100 : undefined,
        bookingShortfall,
        revenueAtRisk: bookingShortfall * AVERAGE_BOOKING_VALUE,
    };
}

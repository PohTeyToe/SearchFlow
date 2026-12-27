/** The dbt tests and tables in words. The raw names stay on the page beside them, because those are what a run prints. */

const TABLES: Record<string, string> = {
    'raw.search_events': 'Searches, as received',
    'raw.click_events': 'Clicks, as received',
    'raw.conversion_events': 'Bookings, as received',
    stg_search_events: 'Searches, cleaned',
    stg_click_events: 'Clicks, cleaned',
    stg_conversion_events: 'Bookings, cleaned',
    int_search_sessions: 'Search sessions',
    int_user_journeys: 'Traveler journeys',
    dim_users: 'Travelers',
    mart_user_segments: 'Traveler segments',
    mart_recommendations: 'Recommended destinations',
    mart_ml_features: 'Hotel booking features',
    fct_search_funnel: 'Daily search funnel',
};
export const readableTable = (name: string) => TABLES[name] ?? words(name.replace(/^(raw\.|stg_|int_|dim_|fct_|mart_)/, ''));

const SHORT: Record<string, string> = { id: 'ID', ctr: 'click rate', avg: 'average', adr: 'nightly rate', at: 'time', is: 'is' };

function words(name: string): string {
    const text = name
        .replace(/_encoded$/, '_code')
        .replace(/^is_repeated_guest$/, 'returning_guest_flag')
        .replace(/^is_canceled$/, 'canceled_flag')
        .replace(/^is_converted$/, 'booked_flag')
        .replace(/_at$/, '_time')
        .split('_')
        .map((word) => SHORT[word] ?? word)
        .join(' ');
    return text[0].toUpperCase() + text.slice(1);
}

/** Rules written as SQL. Their names lose the operators, so nothing short of the rule itself can be read from them. */
const RULES: Record<string, string> = {
    fct_search_funnel_total_clicked_searches_total_searches: 'Never more clicked searches than searches',
    fct_search_funnel_total_converted_clicks_total_clicks_AND_total_converted_searches_total_clicked_searches: 'Never more bookings than clicks, by click and by search',
    int_search_sessions_clicked_searches_search_count: 'Never more clicked searches than searches in a session',
    int_search_sessions_converted_clicks_click_count_AND_converted_searches_clicked_searches: 'Never more bookings than clicks in a session',
    int_user_journeys_attributed_revenue_0_OR_is_converted_1: 'Only a booking brings revenue',
    int_user_journeys_journey_stage_clicked_OR_click_event_id_IS_NOT_NULL: 'Every clicked journey has its click',
    int_user_journeys_journey_stage_converted_OR_click_event_id_IS_NOT_NULL: 'Every booked journey has its click',
    mart_user_segments_segment_high_value_OR_lifetime_revenue_500: 'Everyone above $500 is high value',
};

/** Tests of the calculations themselves, on small made-up cases */
const CASES: Record<string, string> = {
    test_click_position_null_without_clicks: 'A session without clicks has no click position',
    test_conversion_rate_zero_clicks: 'No clicks give a booking rate of 0, not an error',
    test_ctr_zero_searches: 'No searches give a click rate of 0, not an error',
    test_funnel_ignores_sessions_without_a_click_position: 'The average position skips sessions without a click',
    test_null_user_excluded: 'Events without a traveler are left out',
    test_recommendation_score_bounds: 'Recommendation scores stay between 0 and 1',
    test_recommendation_ties_ranked_by_destination: 'Equal recommendations are ranked by name',
    test_session_groups_events: 'Events of one session end up together',
    test_session_outcome_bounced: 'A session without a click counts as bounced',
    test_session_outcome_converted: 'A session with a booking counts as converted',
    test_session_outcome_engaged: 'A session with a click but no booking counts as engaged',
    test_session_split_by_id: 'Two sessions are never mixed',
    test_user_segment_high_value: 'High spenders land in the high value segment',
};

export function readableTest(testName: string, model: string): string {
    if (CASES[testName]) return CASES[testName];
    const table = model.replace(/^raw\./, 'raw_');
    /** What is left of the name after the kind of test and its table */
    const after = (kind: string) => (testName.startsWith(`${kind}_${table}_`) ? testName.slice(kind.length + table.length + 2) : undefined);

    const rule = testName.match(/^dbt_utils_expression_is_true_(.+)$/)?.[1];
    if (rule && RULES[rule]) return RULES[rule];

    const notNull = after('not_null') ?? after('source_not_null');
    if (notNull) return `${words(notNull)} is always filled in`;
    const unique = after('unique') ?? after('source_unique');
    if (unique) return `${words(unique)} never appears twice`;

    const accepted = after('accepted_values');
    if (accepted) {
        const [column, ...values] = accepted.split('__');
        const list = values.map((v) => v.replace(/_/g, ' '));
        return `${words(column)} is ${list.length > 2 ? 'one of ' : ''}${list.slice(0, -1).join(', ')} or ${list.at(-1)}`;
    }
    const range = after('dbt_utils_accepted_range');
    if (range) {
        // dbt writes the larger bound first, and the lower one alone when there is no upper one
        const [column, ...bounds] = range.split('__');
        return bounds.length === 2 ? `${words(column)} is between ${bounds[1]} and ${bounds[0]}` : `${words(column)} is ${bounds[0]} or more`;
    }
    const pair = after('dbt_utils_unique_combination_of_columns');
    if (pair) return `Each ${pair.split('__').map((c) => words(c).toLowerCase().replace(/\bid\b/, 'ID')).join(' and ')} appears together once`;
    const positive = after('positive_value');
    if (positive) return `${words(positive)} is above 0`;
    const ratio = after('valid_ratio');
    if (ratio) return `${words(ratio)} is between 0 and 1`;
    return words(testName);
}

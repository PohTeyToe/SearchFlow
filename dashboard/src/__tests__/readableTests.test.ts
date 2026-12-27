import { describe, it, expect } from 'vitest';
import tests from '../services/dbtTests.json';
import { readableTable, readableTest } from '../services/readableTests';

describe('test names in words', () => {
    it('leaves no field name, code or duplicate meaning in any saved test', () => {
        const seen = new Set<string>();
        for (const { testName, model } of tests) {
            const text = readableTest(testName, model);
            expect(text, testName).not.toMatch(/_|dbt|undefined|not null|accepted/i);
            expect(text, testName).toMatch(/^[A-Z].{8,}/);
            seen.add(`${text} | ${model}`);
            expect(readableTable(model)).not.toMatch(/_|\./);
        }
        expect(seen.size).toBe(tests.length);
    });

    it.each([
        ['not_null_stg_search_events_event_id', 'stg_search_events', 'Event ID is always filled in'],
        ['source_unique_raw_click_events_event_id', 'raw.click_events', 'Event ID never appears twice'],
        ['dbt_utils_accepted_range_mart_recommendations_rank__10__1', 'mart_recommendations', 'Rank is between 1 and 10'],
        ['dbt_utils_accepted_range_dim_users_total_sessions__1', 'dim_users', 'Total sessions is 1 or more'],
        ['accepted_values_stg_search_events_platform__web__ios__android', 'stg_search_events', 'Platform is one of web, ios or android'],
        ['a_test_added_later', 'some_table', 'A test added later'],
    ])('%s', (name, model, text) => expect(readableTest(name, model)).toBe(text));
});

import React, { useState } from 'react';
import { MainLayout } from '../components/layout';
import { MetricNumber } from '../components/motion/MetricNumber';
import { Barcode } from '../components/dashboard/BagTag';
import { LoadingRows, Notice } from '../components/ui/Notice';
import { useDataQualityMetrics, useRecordCounts } from '../hooks';
import { readableTable, readableTest } from '../services/readableTests';
import { formatShare } from '../utils';
import type { DataQualityMetric } from '../types';

type Status = DataQualityMetric['status'];
const STATUS_ORDER: Record<Status, number> = { fail: 0, warn: 1, pass: 2 };
const MARKS: Record<Status, string> = { pass: 'm6 13 5 5 9-11', warn: 'M13 6v9M13 19v1', fail: 'm7 7 12 12M19 7 7 19' };

/** An inspector's stamp */
const Mark: React.FC<{ status: Status; size?: number }> = ({ status, size = 26 }) => (
    <svg className={`mark-${status}`} width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <circle cx="13" cy="13" r="11.5" />
        <path d={MARKS[status]} />
    </svg>
);

/** Tests listed at first. Failures and warnings come first, so nothing urgent is folded away. */
const FIRST = 15;

export const MetricsPage: React.FC = () => {
    const [showAll, setShowAll] = useState(false);
    const { data: qualityMetrics, isLoading: qualityLoading } = useDataQualityMetrics();
    const { data: recordCounts, isLoading: countsLoading } = useRecordCounts();

    const totalTests = qualityMetrics?.length || 0;
    const count = (status: Status) => qualityMetrics?.filter((m) => m.status === status).length || 0;
    const passCount = count('pass');
    const failCount = count('fail');
    const warnCount = count('warn');
    const allPassing = totalTests > 0 && passCount === totalTests;
    const testsByUrgency = [...(qualityMetrics || [])].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
    const noTestsText = qualityMetrics ? 'No test results' : qualityLoading ? 'Loading…' : 'Test results unavailable';
    const totalRecords = recordCounts?.reduce((sum, r) => sum + r.count, 0);

    return (
        <MainLayout
            title="Data Quality & Metrics"
            origin="Simulated data, real test run"
            subtitle="dbt test results and record counts"
            figures={
                <div className="figures">
                    <p>
                        <span className="label">Total Tests</span>
                        <strong>{qualityMetrics ? totalTests : '—'}</strong>
                        <small>
                            {totalTests > 0
                                ? [`${passCount} passing`, failCount && `${failCount} failing`, warnCount && `${warnCount} with warnings`].filter(Boolean).join(', ')
                                : noTestsText}
                        </small>
                    </p>
                    <p><span className="label">Pass Rate</span><strong>{formatShare(passCount, totalTests)}</strong></p>
                    <p>
                        <span className="label">Simulated record count</span>
                        <strong><MetricNumber value={totalRecords} /></strong>
                        <small>{recordCounts ? `across ${recordCounts.length} tables` : countsLoading ? 'Loading…' : 'Record counts unavailable'}</small>
                    </p>
                </div>
            }
        >
            <section>
                <div className="inspected">
                    <div>
                        <h2>Data Quality Tests</h2>
                        <p className="lead">
                            Saved dbt run from Dec 27, 2026 on 10,000 generated events and two sample hotel bookings. The Record Counts table uses separate simulated traffic.
                        </p>
                    </div>
                    <strong className={`stamp ${failCount > 0 ? 'bad' : ''}`}>
                        {totalTests === 0
                            ? noTestsText
                            : allPassing ? 'All passing' : failCount > 0 ? `${failCount} failing` : `${warnCount} with warnings`}
                    </strong>
                </div>
                {totalTests > 0 && (
                    <div className="stamps" aria-hidden="true">{testsByUrgency.map((m) => <span key={m.testName} title={readableTest(m.testName, m.model)}><Mark status={m.status} /></span>)}</div>
                )}
                {qualityLoading ? <LoadingRows label="Loading test results" /> : totalTests === 0 ? <Notice text="There is nothing to inspect yet." /> : (
                    <table className="list tests">
                        <thead><tr><th>Test</th><th>Table</th><th className="num">Time</th><th>Status</th></tr></thead>
                        <tbody>
                            {(showAll ? testsByUrgency : testsByUrgency.slice(0, Math.max(FIRST, failCount + warnCount))).map((metric) => (
                                <tr key={metric.testName} className={metric.status}>
                                    <td>
                                        <b>{readableTest(metric.testName, metric.model)}</b>
                                        <code>{metric.testName}</code>
                                        {metric.message && <p>{metric.message}</p>}
                                    </td>
                                    <td>{readableTable(metric.model)}<code>{metric.model}</code></td>
                                    <td className="num">{metric.executionTime.toFixed(2)}s</td>
                                    <td><span className="verdict"><Mark status={metric.status} size={22} /> {metric.status}</span></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
                {!showAll && totalTests > Math.max(FIRST, failCount + warnCount) && (
                    <button type="button" className="more" onClick={() => setShowAll(true)}>Show all {totalTests} tests</button>
                )}
            </section>

            <section className="records">
                <h2>Record Counts</h2>
                <p className="lead">Rows per warehouse table in the simulated data, and growth since midnight UTC</p>
                {countsLoading ? <LoadingRows label="Loading record counts" rows={4} /> : (
                    <ul>
                        {(recordCounts || []).map((rc) => (
                            <li key={rc.table} className="bagtag">
                                <Barcode text={rc.table} />
                                <p className="bagtag-route"><b>{readableTable(rc.table)}</b><code>{rc.table}</code><span>{rc.deltaPercent > 0 ? '▲ +' : rc.deltaPercent < 0 ? '▼ ' : ''}{rc.deltaPercent.toFixed(1)}%</span></p>
                                <p className="bagtag-code"><MetricNumber value={rc.count} /></p>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </MainLayout>
    );
};

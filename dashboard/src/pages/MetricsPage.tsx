import React from 'react';
import { motion } from 'framer-motion';
import { MainLayout } from '../components/layout';
import { AnimatedNumber } from '../components/motion/AnimatedNumber';
import { StaggerContainer, staggerItem } from '../components/motion/StaggerContainer';
import { Badge } from '../components/ui';
import { useDataQualityMetrics, useRecordCounts } from '../hooks';
import { CheckCircle, XCircle, AlertTriangle, Database, ArrowUp, ArrowDown, Minus } from 'lucide-react';
import { formatShare } from '../utils';
import type { DataQualityMetric } from '../types';

const STATUS_ORDER: Record<DataQualityMetric['status'], number> = { fail: 0, warn: 1, pass: 2 };

export const MetricsPage: React.FC = () => {
    const { data: qualityMetrics, isLoading: qualityLoading } = useDataQualityMetrics();
    const { data: recordCounts, isLoading: countsLoading } = useRecordCounts();

    const totalTests = qualityMetrics?.length || 0;
    const passCount = qualityMetrics?.filter((m) => m.status === 'pass').length || 0;
    const failCount = qualityMetrics?.filter((m) => m.status === 'fail').length || 0;
    const warnCount = qualityMetrics?.filter((m) => m.status === 'warn').length || 0;
    const allPassing = totalTests > 0 && passCount === totalTests;
    const testsByUrgency = [...(qualityMetrics || [])].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
    const noTestsText = qualityMetrics ? 'No test results' : qualityLoading ? 'Loading…' : 'Test results unavailable';
    const totalRecords = recordCounts?.reduce((sum, r) => sum + r.count, 0);

    const statusVariant = (status: DataQualityMetric['status']): 'success' | 'error' | 'warning' => {
        if (status === 'pass') return 'success';
        if (status === 'fail') return 'error';
        return 'warning';
    };

    const statusIcon = (status: DataQualityMetric['status']) => {
        if (status === 'pass') return <CheckCircle className="w-3.5 h-3.5" style={{ color: 'var(--success)' }} />;
        if (status === 'fail') return <XCircle className="w-3.5 h-3.5" style={{ color: 'var(--danger)' }} />;
        return <AlertTriangle className="w-3.5 h-3.5" style={{ color: 'var(--warning)' }} />;
    };

    return (
        <MainLayout
            title="Data Quality & Metrics"
            subtitle="dbt test results and record counts"
        >
            <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: [0.05, 0.7, 0.1, 1] }}
            >
                {/* Summary cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                    {/* Total Tests */}
                    <div
                        className="rounded-xl p-5"
                        style={{
                            backgroundColor: 'var(--bg-card)',
                            border: '1px solid var(--border-subtle)',
                        }}
                    >
                        <div className="flex items-center gap-2 mb-3">
                            <div
                                className="w-7 h-7 rounded-lg flex items-center justify-center"
                                style={{ backgroundColor: 'var(--accent-subtle)' }}
                            >
                                <CheckCircle className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                            </div>
                            <span className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                Total Tests
                            </span>
                        </div>
                        <span className="text-3xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {qualityMetrics ? totalTests : '—'}
                        </span>
                        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                            {totalTests > 0
                                ? [`${passCount} passing`, failCount && `${failCount} failing`, warnCount && `${warnCount} with warnings`].filter(Boolean).join(', ')
                                : noTestsText}
                        </p>
                    </div>

                    {/* Pass Rate */}
                    <div
                        className="rounded-xl p-5"
                        style={{
                            backgroundColor: 'var(--bg-card)',
                            border: '1px solid var(--border-subtle)',
                        }}
                    >
                        <div className="flex items-center gap-2 mb-3">
                            <div
                                className="w-7 h-7 rounded-lg flex items-center justify-center"
                                style={{ backgroundColor: allPassing ? 'rgba(16, 185, 129, 0.1)' : failCount > 0 ? 'rgba(239, 68, 68, 0.1)' : 'var(--accent-subtle)' }}
                            >
                                {allPassing
                                    ? <CheckCircle className="w-3.5 h-3.5" style={{ color: 'var(--success)' }} />
                                    : <AlertTriangle className="w-3.5 h-3.5" style={{ color: failCount > 0 ? 'var(--danger)' : 'var(--text-muted)' }} />
                                }
                            </div>
                            <span className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                Pass Rate
                            </span>
                        </div>
                        <span className="text-3xl font-bold tabular-nums block" style={{ color: 'var(--text-primary)' }}>
                            {formatShare(passCount, totalTests)}
                        </span>
                    </div>

                    {/* Record Count */}
                    <div
                        className="rounded-xl p-5"
                        style={{
                            backgroundColor: 'var(--bg-card)',
                            border: '1px solid var(--border-subtle)',
                        }}
                    >
                        <div className="flex items-center gap-2 mb-3">
                            <div
                                className="w-7 h-7 rounded-lg flex items-center justify-center"
                                style={{ backgroundColor: 'var(--accent-subtle)' }}
                            >
                                <Database className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                            </div>
                            <span className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                Record Count
                            </span>
                        </div>
                        <AnimatedNumber
                            value={totalRecords}
                            className="text-3xl font-bold tabular-nums block"
                            duration={1.2}
                        />
                        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                            {recordCounts
                                ? `across ${recordCounts.length} tables`
                                : countsLoading ? 'Loading…' : 'Record counts unavailable'}
                        </p>
                    </div>
                </div>

                {/* Data Quality Table */}
                <div
                    className="rounded-2xl overflow-hidden mb-8"
                    style={{
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border-subtle)',
                    }}
                >
                    <div className="px-6 py-5 flex items-center justify-between">
                        <div>
                            <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                                Data Quality Tests
                            </h2>
                            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                                A real dbt run on 10,000 events from the event generator, Dec 25, 2026. Warnings do not fail the run.
                            </p>
                        </div>
                        <Badge variant={allPassing ? 'success' : failCount > 0 ? 'error' : warnCount > 0 ? 'warning' : 'default'}>
                            {totalTests === 0
                                ? noTestsText
                                : allPassing ? 'All passing' : failCount > 0 ? `${failCount} failing` : `${warnCount} with warnings`}
                        </Badge>
                    </div>

                    {qualityLoading ? (
                        <div className="px-6 pb-6">
                            <div className="animate-pulse space-y-3">
                                {Array.from({ length: 5 }).map((_, i) => (
                                    <div key={i} className="h-10 rounded-lg" style={{ backgroundColor: 'var(--bg-card-hover)' }} />
                                ))}
                            </div>
                        </div>
                    ) : (
                        <table className="w-full">
                            <thead>
                                <tr style={{ borderTop: '1px solid var(--border-subtle)' }}>
                                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                        Test
                                    </th>
                                    <th className="hidden sm:table-cell px-6 py-3 text-left text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                        Model
                                    </th>
                                    <th className="hidden sm:table-cell px-6 py-3 text-right text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                        Time
                                    </th>
                                    <th className="px-6 py-3 text-center text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                        Status
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {testsByUrgency.map((metric, i) => (
                                    <motion.tr
                                        key={metric.testName}
                                        className="transition-colors"
                                        style={{ borderTop: '1px solid var(--border-subtle)' }}
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{
                                            duration: 0.25,
                                            delay: Math.min(i, 15) * 0.02,
                                            ease: [0.05, 0.7, 0.1, 1],
                                        }}
                                        whileHover={{ backgroundColor: 'var(--bg-card-hover)' }}
                                    >
                                        <td className="px-6 py-3">
                                            <span className="text-sm font-medium break-all" style={{ color: 'var(--text-primary)' }}>
                                                {metric.testName}
                                            </span>
                                            {metric.message && (
                                                <p className="text-xs mt-0.5" style={{ color: metric.status === 'fail' ? 'var(--danger-text)' : 'var(--text-muted)' }}>
                                                    {metric.message}
                                                </p>
                                            )}
                                        </td>
                                        <td className="hidden sm:table-cell px-6 py-3">
                                            <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                                                {metric.model}
                                            </span>
                                        </td>
                                        <td className="hidden sm:table-cell px-6 py-3 text-right">
                                            <span className="text-sm tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                                {metric.executionTime.toFixed(2)}s
                                            </span>
                                        </td>
                                        <td className="px-6 py-3">
                                            <div className="flex justify-center">
                                                <Badge variant={statusVariant(metric.status)} size="sm">
                                                    <span className="flex items-center gap-1">
                                                        {statusIcon(metric.status)}
                                                        {metric.status}
                                                    </span>
                                                </Badge>
                                            </div>
                                        </td>
                                    </motion.tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>

                {/* Record Counts */}
                <div className="mb-2">
                    <h2 className="text-lg font-semibold tracking-tight mb-1" style={{ color: 'var(--text-primary)' }}>
                        Record Counts
                    </h2>
                    <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>
                        Rows per warehouse table in the simulated data, and growth since midnight UTC
                    </p>
                </div>

                {countsLoading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="animate-pulse h-24 rounded-xl" style={{ backgroundColor: 'var(--bg-card)' }} />
                        ))}
                    </div>
                ) : (
                    <StaggerContainer className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" staggerDelay={0.04} initialDelay={0.1}>
                        {(recordCounts || []).map((rc) => (
                            <motion.div
                                key={rc.table}
                                variants={staggerItem}
                                className="rounded-xl p-5 transition-colors"
                                style={{
                                    backgroundColor: 'var(--bg-card)',
                                    border: '1px solid var(--border-subtle)',
                                }}
                                whileHover={{
                                    backgroundColor: 'var(--bg-card-hover)',
                                    borderColor: 'var(--border-hover)',
                                }}
                            >
                                <div className="flex items-center gap-2 mb-3">
                                    <Database className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                                    <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                                        {rc.table}
                                    </span>
                                </div>
                                <div className="flex items-end justify-between">
                                    <AnimatedNumber
                                        value={rc.count}
                                        className="text-2xl font-bold tabular-nums block"
                                        duration={1}
                                    />
                                    <div className="flex items-center gap-1">
                                        {rc.deltaPercent > 0 ? (
                                            <ArrowUp className="w-3.5 h-3.5" style={{ color: 'var(--success)' }} />
                                        ) : rc.deltaPercent < 0 ? (
                                            <ArrowDown className="w-3.5 h-3.5" style={{ color: 'var(--danger)' }} />
                                        ) : (
                                            <Minus className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                                        )}
                                        <span
                                            className="text-xs font-medium tabular-nums"
                                            style={{
                                                color: rc.deltaPercent > 0
                                                    ? 'var(--success-text)'
                                                    : rc.deltaPercent < 0
                                                        ? 'var(--danger-text)'
                                                        : 'var(--text-muted)',
                                            }}
                                        >
                                            {rc.deltaPercent > 0 ? '+' : ''}{rc.deltaPercent.toFixed(1)}%
                                        </span>
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </StaggerContainer>
                )}
            </motion.div>
        </MainLayout>
    );
};

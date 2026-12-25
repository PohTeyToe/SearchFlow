import React, { useState, useRef, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChurnBadge } from './ChurnBadge';
import { Badge } from '../ui/Badge';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import { describeFactor, churnRiskLevel, formatRelativeTime } from '../../utils';
import type { User, UserSegment2 } from '../../types';

interface UserTableProps {
    users: User[];
}

type SortField = 'userId' | 'churnProbability' | 'lastActive' | 'segment';
type SortDirection = 'asc' | 'desc';

const SEGMENT_LABELS: Record<UserSegment2, string> = {
    high_value: 'High Value',
    at_risk: 'At Risk',
    new_user: 'New User',
    regular: 'Regular',
    abandoned_search: 'Abandoned',
};

const SEGMENT_VARIANTS: Record<UserSegment2, 'success' | 'error' | 'info' | 'default' | 'warning'> = {
    high_value: 'success',
    at_risk: 'error',
    new_user: 'info',
    regular: 'default',
    abandoned_search: 'warning',
};

/** Rows shown at first, and added by each "Show more" */
const PAGE_SIZE = 25;

const SEGMENT_FILTERS: { value: string; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'high_value', label: 'High Value' },
    { value: 'at_risk', label: 'At Risk' },
    { value: 'new_user', label: 'New User' },
    { value: 'regular', label: 'Regular' },
    { value: 'abandoned_search', label: 'Abandoned' },
];

const RISK_COLORS = {
    low: { fg: 'var(--success)', text: 'var(--success-text)', bg: 'rgba(16, 185, 129, 0.1)' },
    medium: { fg: 'var(--warning)', text: 'var(--warning-text)', bg: 'rgba(245, 158, 11, 0.1)' },
    high: { fg: 'var(--danger)', text: 'var(--danger-text)', bg: 'rgba(239, 68, 68, 0.1)' },
};
const getRiskColor = (probability: number) => RISK_COLORS[churnRiskLevel(probability)].fg;
const getRiskTextColor = (probability: number) => RISK_COLORS[churnRiskLevel(probability)].text;
const getRiskBgColor = (probability: number) => RISK_COLORS[churnRiskLevel(probability)].bg;

interface SortHeaderProps {
    field: SortField;
    sortField: SortField;
    sortDir: SortDirection;
    onSort: (field: SortField) => void;
    children: React.ReactNode;
}

const SortHeader: React.FC<SortHeaderProps> = ({ field, sortField, sortDir, onSort, children }) => {
    const active = sortField === field;
    const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;

    return (
        <th
            className="px-4 py-3 text-left"
            aria-sort={!active ? 'none' : sortDir === 'asc' ? 'ascending' : 'descending'}
        >
            <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium uppercase tracking-wider transition-colors"
                style={{ color: active ? 'var(--text-primary)' : 'var(--text-muted)' }}
                onClick={() => onSort(field)}
            >
                {children}
                <Icon
                    className="w-3 h-3"
                    style={{ color: active ? 'var(--accent)' : undefined, opacity: active ? 1 : 0.4 }}
                />
            </button>
        </th>
    );
};

const HoverPreviewCard: React.FC<{ user: User; topY: number }> = ({ user, topY }) => {
    const prob = user.churnPrediction.probability;
    const topFactors = user.churnPrediction.topFactors.slice(0, 3);
    const maxAbsValue = Math.max(...topFactors.map(f => Math.abs(f.value)), 0.01);

    return (
        <motion.div
            key="preview-card"
            initial={{ opacity: 0, x: -8, scale: 0.95 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -8, scale: 0.95 }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            style={{
                position: 'absolute',
                right: -296,
                top: topY - 80,
                width: 280,
                padding: 16,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-default)',
                borderRadius: 12,
                boxShadow: '0 12px 40px rgba(0,0,0,0.3)',
                zIndex: 50,
                pointerEvents: 'none',
            }}
        >
            {/* User ID + Segment badge */}
            <div className="flex items-center justify-between mb-3">
                <span
                    className="text-sm font-mono font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                >
                    {user.userId}
                </span>
                <Badge variant={SEGMENT_VARIANTS[user.segment]} size="sm">
                    {SEGMENT_LABELS[user.segment]}
                </Badge>
            </div>

            {/* Churn probability bar */}
            <div className="mb-3">
                <div className="flex items-center justify-between mb-1">
                    <span
                        className="text-xs"
                        style={{ color: 'var(--text-muted)' }}
                    >
                        Churn Probability
                    </span>
                    <span
                        className="text-xs font-semibold"
                        style={{ color: getRiskTextColor(prob) }}
                    >
                        {(prob * 100).toFixed(0)}%
                    </span>
                </div>
                <div
                    className="w-full h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: getRiskBgColor(prob) }}
                >
                    <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                            width: `${prob * 100}%`,
                            backgroundColor: getRiskColor(prob),
                        }}
                    />
                </div>
            </div>

            {/* Top SHAP factors */}
            {topFactors.length > 0 && (
                <div className="mb-3">
                    <span
                        className="text-xs font-medium block mb-2"
                        style={{ color: 'var(--text-muted)' }}
                    >
                        Top Factors
                    </span>
                    <div className="flex flex-col gap-1.5">
                        {topFactors.map((factor) => {
                            const barWidth = (Math.abs(factor.value) / maxAbsValue) * 100;
                            const barColor = factor.direction === 'increases'
                                ? 'var(--danger)'
                                : 'var(--success)';
                            const barBg = factor.direction === 'increases'
                                ? 'rgba(239, 68, 68, 0.15)'
                                : 'rgba(16, 185, 129, 0.15)';

                            return (
                                <div key={factor.feature}>
                                    <div className="flex items-center justify-between mb-0.5">
                                        <span
                                            className="text-xs truncate"
                                            style={{
                                                color: 'var(--text-secondary)',
                                                maxWidth: 180,
                                            }}
                                        >
                                            {factor.featureLabel}
                                        </span>
                                        <span
                                            className="text-xs font-mono"
                                            style={{ color: factor.direction === 'increases' ? 'var(--danger-text)' : 'var(--success-text)' }}
                                        >
                                            {factor.direction === 'increases' ? '+' : '\u2212'}
                                            {Math.abs(factor.value).toFixed(2)}
                                        </span>
                                    </div>
                                    <div
                                        className="w-full h-1 rounded-full overflow-hidden"
                                        style={{ backgroundColor: barBg }}
                                    >
                                        <div
                                            className="h-full rounded-full"
                                            style={{
                                                width: `${barWidth}%`,
                                                backgroundColor: barColor,
                                            }}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* CTA */}
            <span
                className="text-xs font-medium"
                style={{ color: 'var(--accent)' }}
            >
                Click to explore &rarr;
            </span>
        </motion.div>
    );
};

export const UserTable: React.FC<UserTableProps> = ({ users }) => {
    const navigate = useNavigate();
    const [search, setSearch] = useState('');
    const [segmentFilter, setSegmentFilter] = useState<string>('all');
    const [sortField, setSortField] = useState<SortField>('churnProbability');
    const [sortDir, setSortDir] = useState<SortDirection>('desc');
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [hoveredUserId, setHoveredUserId] = useState<string | null>(null);
    const [hoveredRowY, setHoveredRowY] = useState(0);
    const tableContainerRef = useRef<HTMLDivElement>(null);

    const handleSort = (field: SortField) => {
        if (sortField === field) {
            setSortDir(d => d === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortDir('desc');
        }
    };

    const query = search.trim();
    const matchingSearch = useMemo(
        () => users.filter(u => u.userId.toLowerCase().includes(query.toLowerCase())),
        [users, query],
    );

    const filtered = useMemo(() => {
        const inSegment = segmentFilter === 'all'
            ? matchingSearch
            : matchingSearch.filter(u => u.segment === segmentFilter);
        return [...inSegment].sort((a, b) => {
            let cmp = 0;
            switch (sortField) {
                case 'userId':
                    cmp = a.userId.localeCompare(b.userId);
                    break;
                case 'churnProbability':
                    cmp = a.churnPrediction.probability - b.churnPrediction.probability;
                    break;
                case 'lastActive':
                    cmp = new Date(a.lastActive).getTime() - new Date(b.lastActive).getTime();
                    break;
                case 'segment':
                    cmp = a.segment.localeCompare(b.segment);
                    break;
            }
            return sortDir === 'asc' ? cmp : -cmp;
        });
    }, [matchingSearch, segmentFilter, sortField, sortDir]);

    const shown = filtered.slice(0, limit);

    const segmentLabel = SEGMENT_FILTERS.find(seg => seg.value === segmentFilter)?.label;
    const emptyMessage = users.length === 0
        ? 'No users yet'
        : matchingSearch.length === 0
            ? `No users match "${query}"`
            : query
                ? `No ${segmentLabel} users match "${query}". Other segments have ${matchingSearch.length}.`
                : `No users in the ${segmentLabel} segment`;

    const hoveredUser = useMemo(
        () => (hoveredUserId ? filtered.find(u => u.userId === hoveredUserId) ?? null : null),
        [hoveredUserId, filtered],
    );

    return (
        <div>
            {/* Controls: search + segment filter tabs */}
            <div className="flex flex-col sm:flex-row gap-4 mb-4">
                {/* Search input with glowing accent border on focus */}
                <div className="relative flex-1 max-w-sm">
                    <Search
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4"
                        style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search users..."
                        className="w-full pl-9 pr-3 py-2 rounded-lg text-sm outline-none placeholder:text-[var(--text-muted)] dark:placeholder:text-gray-400 transition-all duration-200"
                        style={{
                            backgroundColor: 'var(--bg-card)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-primary)',
                        }}
                        onFocus={(e) => {
                            e.currentTarget.style.borderColor = 'var(--accent)';
                            e.currentTarget.style.boxShadow = '0 0 0 3px var(--accent-subtle)';
                        }}
                        onBlur={(e) => {
                            e.currentTarget.style.borderColor = 'var(--border-subtle)';
                            e.currentTarget.style.boxShadow = 'none';
                        }}
                    />
                </div>

                {/* Animated segment filter tabs */}
                <div
                    className="flex items-center gap-1 p-1 rounded-lg overflow-x-auto"
                    style={{ backgroundColor: 'var(--bg-card)' }}
                >
                    {SEGMENT_FILTERS.map((seg) => (
                        <button
                            key={seg.value}
                            onClick={() => setSegmentFilter(seg.value)}
                            className="relative px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap"
                            style={{
                                color: segmentFilter === seg.value ? 'var(--text-primary)' : 'var(--text-muted)',
                            }}
                        >
                            {segmentFilter === seg.value && (
                                <motion.div
                                    layoutId="segment-indicator"
                                    className="absolute inset-0 rounded-md"
                                    style={{ backgroundColor: 'var(--accent-subtle)' }}
                                    transition={{ type: 'spring', bounce: 0.15, duration: 0.5 }}
                                />
                            )}
                            <span className="relative z-10">{seg.label}</span>
                        </button>
                    ))}
                </div>
            </div>

            <p role="status" className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                {filtered.length} of {users.length} users{filtered.length > limit && `, first ${limit} shown`}
            </p>

            {/* Table container */}
            <div
                ref={tableContainerRef}
                className="rounded-xl overflow-hidden"
                style={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border-subtle)',
                    position: 'relative',
                }}
            >
                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr
                                style={{
                                    borderBottom: '1px solid var(--border-subtle)',
                                }}
                            >
                                <SortHeader field="userId" sortField={sortField} sortDir={sortDir} onSort={handleSort}>User ID</SortHeader>
                                <SortHeader field="churnProbability" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Churn Risk</SortHeader>
                                <th
                                    className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider"
                                    style={{ color: 'var(--text-muted)' }}
                                >
                                    Top Factor
                                </th>
                                <SortHeader field="lastActive" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Last Active</SortHeader>
                                <SortHeader field="segment" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Segment</SortHeader>
                            </tr>
                        </thead>
                        <tbody>
                            <AnimatePresence mode="popLayout">
                                {shown.map((user, index) => (
                                    <motion.tr
                                        key={user.userId}
                                        initial={{ opacity: 0, y: 12 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -8 }}
                                        transition={{
                                            delay: (index % PAGE_SIZE) * 0.02,
                                            duration: 0.3,
                                            ease: [0.2, 0, 0, 1],
                                        }}
                                        whileHover={{ y: -2 }}
                                        onClick={() => navigate(`/users/${user.userId}`)}
                                        className="cursor-pointer transition-colors"
                                        style={{
                                            borderBottom: '1px solid var(--border-subtle)',
                                        }}
                                        onMouseEnter={(e) => {
                                            (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-card-hover)';
                                            setHoveredUserId(user.userId);
                                            if (tableContainerRef.current) {
                                                const rowRect = e.currentTarget.getBoundingClientRect();
                                                const containerRect = tableContainerRef.current.getBoundingClientRect();
                                                setHoveredRowY(rowRect.top - containerRect.top + rowRect.height / 2);
                                            }
                                        }}
                                        onMouseLeave={(e) => {
                                            (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent';
                                            setHoveredUserId(null);
                                        }}
                                    >
                                        <td
                                            className="px-4 py-3 text-sm font-mono"
                                            style={{ color: 'var(--text-primary)' }}
                                        >
                                            {/* The row click is mouse only; the link serves keyboard users */}
                                            <Link to={`/users/${user.userId}`} onClick={(e) => e.stopPropagation()}>
                                                {user.userId}
                                            </Link>
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex items-center gap-3">
                                                {/* Mini progress bar */}
                                                <div
                                                    className="w-16 h-1.5 rounded-full overflow-hidden flex-shrink-0"
                                                    style={{ backgroundColor: getRiskBgColor(user.churnPrediction.probability) }}
                                                >
                                                    <motion.div
                                                        className="h-full rounded-full"
                                                        style={{ backgroundColor: getRiskColor(user.churnPrediction.probability) }}
                                                        initial={{ width: 0 }}
                                                        animate={{ width: `${user.churnPrediction.probability * 100}%` }}
                                                        transition={{ delay: (index % PAGE_SIZE) * 0.02 + 0.2, duration: 0.6, ease: 'easeOut' }}
                                                    />
                                                </div>
                                                <ChurnBadge probability={user.churnPrediction.probability} size="sm" />
                                            </div>
                                        </td>
                                        <td
                                            className="px-4 py-3 text-sm max-sm:whitespace-nowrap"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {describeFactor(user.churnPrediction.topFactors[0])}
                                        </td>
                                        <td
                                            className="px-4 py-3 text-sm"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {formatRelativeTime(user.lastActive)}
                                        </td>
                                        <td className="px-4 py-3">
                                            <Badge variant={SEGMENT_VARIANTS[user.segment]} size="sm">
                                                {SEGMENT_LABELS[user.segment]}
                                            </Badge>
                                        </td>
                                    </motion.tr>
                                ))}
                            </AnimatePresence>
                        </tbody>
                    </table>
                </div>

                {filtered.length > limit && (
                    <button
                        type="button"
                        className="w-full py-3 text-sm font-medium"
                        style={{ color: 'var(--accent)' }}
                        onClick={() => setLimit(limit + PAGE_SIZE)}
                    >
                        Show {Math.min(PAGE_SIZE, filtered.length - limit)} more
                    </button>
                )}

                {/* Hover preview card */}
                <AnimatePresence>
                    {hoveredUser && (
                        <HoverPreviewCard
                            user={hoveredUser}
                            topY={hoveredRowY}
                        />
                    )}
                </AnimatePresence>

                {filtered.length === 0 && (
                    <div
                        className="py-12 text-center text-sm"
                        style={{ color: 'var(--text-muted)' }}
                    >
                        <p>{emptyMessage}</p>
                        {users.length > 0 && (
                            <button
                                type="button"
                                className="mt-2 font-medium"
                                style={{ color: 'var(--accent)' }}
                                onClick={() => { setSearch(''); setSegmentFilter('all'); }}
                            >
                                Clear filters
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

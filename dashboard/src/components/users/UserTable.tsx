import React, { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ChurnBadge } from './ChurnBadge';
import { Badge } from '../ui/Badge';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import { describeFactor, churnRiskLevel, formatRelativeTime } from '../../utils';
import type { User, UserSegment2 } from '../../types';

interface UserTableProps {
    users: User[];
}

type SortField = 'userId' | 'riskScore' | 'lastActive' | 'segment';
type SortDirection = 'asc' | 'desc';

const SEGMENT_LABELS: Record<UserSegment2, string> = {
    high_value: 'High Value',
    at_risk: 'Inactive',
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
    { value: 'at_risk', label: 'Inactive' },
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
            className="px-1 sm:px-4 py-3 text-left"
            aria-sort={!active ? 'none' : sortDir === 'asc' ? 'ascending' : 'descending'}
        >
            <button
                type="button"
                className="inline-flex items-center gap-1 text-[10px] sm:text-xs font-medium uppercase sm:tracking-wider transition-colors"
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

export const UserTable: React.FC<UserTableProps> = ({ users }) => {
    const navigate = useNavigate();
    const [search, setSearch] = useState('');
    const [segmentFilter, setSegmentFilter] = useState<string>('all');
    const [sortField, setSortField] = useState<SortField>('riskScore');
    const [sortDir, setSortDir] = useState<SortDirection>('desc');
    const [limit, setLimit] = useState(PAGE_SIZE);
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
                case 'riskScore':
                    cmp = a.riskScore.score - b.riskScore.score;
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
                    className="flex flex-wrap items-center gap-1 p-1 rounded-lg"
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
                className="rounded-xl overflow-hidden"
                style={{
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border-subtle)',
                    position: 'relative',
                }}
            >
                <div className="overflow-x-auto">
                    <table className="w-full max-sm:table-fixed">
                        <thead>
                            <tr className="max-sm:grid max-sm:grid-cols-4 max-sm:items-center"
                                style={{
                                    borderBottom: '1px solid var(--border-subtle)',
                                }}
                            >
                                <SortHeader field="userId" sortField={sortField} sortDir={sortDir} onSort={handleSort}>User ID</SortHeader>
                                <SortHeader field="riskScore" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Demo Risk Score</SortHeader>
                                <th
                                    className="hidden sm:table-cell px-4 py-3 text-left text-xs font-medium uppercase tracking-wider"
                                    style={{ color: 'var(--text-muted)' }}
                                >
                                    Top Factor
                                </th>
                                <SortHeader field="lastActive" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Last Active</SortHeader>
                                <SortHeader field="segment" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Segment</SortHeader>
                            </tr>
                        </thead>
                        <tbody>
                            {shown.map((user, index) => (
                                <motion.tr
                                    key={user.userId}
                                    initial={{ opacity: 0, y: 12 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{
                                        delay: (index % PAGE_SIZE) * 0.02,
                                        duration: 0.3,
                                        ease: [0.2, 0, 0, 1],
                                    }}
                                    whileHover={{ y: -2 }}
                                    onClick={() => navigate(`/users/${user.userId}`)}
                                    className="cursor-pointer transition-colors hover:bg-[var(--bg-card-hover)] max-sm:grid max-sm:grid-cols-4 max-sm:items-center"
                                    style={{
                                        borderBottom: '1px solid var(--border-subtle)',
                                    }}
                                >
                                    <td
                                        className="px-1 sm:px-4 py-3 text-xs sm:text-sm font-mono"
                                        style={{ color: 'var(--text-primary)' }}
                                    >
                                        {/* The row click is mouse only; the link serves keyboard users */}
                                        <Link to={`/users/${user.userId}`} onClick={(e) => e.stopPropagation()}>
                                            {user.userId}
                                        </Link>
                                    </td>
                                    <td className="px-1 sm:px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            {/* Mini progress bar */}
                                            <div
                                                className="hidden sm:block w-16 h-1.5 rounded-full overflow-hidden flex-shrink-0"
                                                style={{ backgroundColor: getRiskBgColor(user.riskScore.score) }}
                                            >
                                                <motion.div
                                                    className="h-full rounded-full"
                                                    style={{ backgroundColor: getRiskColor(user.riskScore.score) }}
                                                    initial={{ width: 0 }}
                                                    animate={{ width: `${user.riskScore.score * 100}%` }}
                                                    transition={{ delay: (index % PAGE_SIZE) * 0.02 + 0.2, duration: 0.6, ease: 'easeOut' }}
                                                />
                                            </div>
                                            <ChurnBadge probability={user.riskScore.score} size="sm" />
                                        </div>
                                    </td>
                                    <td
                                        className="px-1 sm:px-4 py-3 text-xs sm:text-sm max-sm:order-last max-sm:col-span-4 max-sm:px-2 max-sm:pt-0 max-sm:text-xs"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {describeFactor(user.riskScore.topFactors[0])}
                                    </td>
                                    <td
                                        className="px-1 sm:px-4 py-3 text-xs sm:text-sm"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {formatRelativeTime(user.lastActive)}
                                    </td>
                                    <td className="px-1 sm:px-4 py-3">
                                        <Badge variant={SEGMENT_VARIANTS[user.segment]} size="sm">
                                            {SEGMENT_LABELS[user.segment]}
                                        </Badge>
                                    </td>
                                </motion.tr>
                            ))}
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

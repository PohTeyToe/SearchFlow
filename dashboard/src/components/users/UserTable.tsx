import React, { useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import { churnRiskLevel, describeFactor, formatRelativeTime } from '../../utils';
import { useMediaQuery } from '../../hooks/useCustomHooks';
import type { User } from '../../types';
import { ObjectIcon } from '../xray/objects';
import { BagReport } from './BagReport';
import { RiskSpread } from './RiskSpread';
import { SEGMENT_LABELS } from './segments';

interface UserTableProps {
    users: User[];
}

type SortField = 'userId' | 'riskScore' | 'lastActive' | 'segment';
type SortDirection = 'asc' | 'desc';

/** Rows shown at first, and added by each "Show more" */
const PAGE_SIZE = 25;

const SEGMENT_FILTERS: { value: string; label: string }[] = [
    { value: 'all', label: 'All' },
    ...Object.entries(SEGMENT_LABELS).map(([value, label]) => ({ value, label })),
];

const SORT_FIELDS: { value: SortField; label: string }[] = [
    { value: 'riskScore', label: 'Demo Risk Score' },
    { value: 'userId', label: 'User ID' },
    { value: 'lastActive', label: 'Last Active' },
    { value: 'segment', label: 'Segment' },
];

interface SortHeaderProps {
    field: SortField;
    sortField: SortField;
    sortDir: SortDirection;
    onSort: (field: SortField) => void;
}

const SortHeader: React.FC<SortHeaderProps> = ({ field, sortField, sortDir, onSort }) => {
    const active = sortField === field;
    const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;

    return (
        <th className={`col-${field}`} aria-sort={!active ? 'none' : sortDir === 'asc' ? 'ascending' : 'descending'}>
            <button type="button" className={active ? 'active' : ''} onClick={() => onSort(field)}>
                {SORT_FIELDS.find((f) => f.value === field)!.label}
                <Icon />
            </button>
        </th>
    );
};

export const UserTable: React.FC<UserTableProps> = ({ users }) => {
    const [params, setParams] = useSearchParams();
    const [search, setSearch] = useState('');
    const [segmentFilter, setSegmentFilter] = useState<string>('all');
    const [sortField, setSortField] = useState<SortField>('riskScore');
    const [sortDir, setSortDir] = useState<SortDirection>('desc');
    const [limit, setLimit] = useState(PAGE_SIZE);
    // Without room beside the list, the report opens under the row it belongs to
    const stacked = useMediaQuery('(max-width: 1099px)');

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

    // The address remembers whose bag is open, so a reload or a shared link shows the same person
    const asked = params.get('user');
    const selected = asked ? users.find((u) => u.userId === asked) : stacked ? undefined : filtered[0];
    const openInRow = stacked && !!selected && shown.includes(selected);
    const select = (userId: string) => setParams(stacked && userId === asked ? {} : { user: userId }, { replace: true });

    const report = asked && !selected
        ? <p className="report-note" role="alert">There is no user called {asked}.</p>
        : selected && <BagReport key={selected.userId} user={selected} />;

    return (
        <>
            {users.length > 0 && <RiskSpread users={users} matching={filtered} selected={selected?.userId} onSelect={select} />}

            <div className="users">
                <div>
                    <div className="filters">
                        <label className="field">
                            <Search />
                            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users..." aria-label="Search users" />
                        </label>
                        <div className="segments" role="group" aria-label="Segment">
                            {SEGMENT_FILTERS.map((seg) => (
                                <button key={seg.value} type="button" aria-pressed={segmentFilter === seg.value} onClick={() => setSegmentFilter(seg.value)}>
                                    {seg.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="list-head">
                        <p role="status">
                            {filtered.length} of {users.length} users{filtered.length > limit && `, first ${limit} shown`}
                        </p>
                        {stacked && (
                            <label>
                                Sort by{' '}
                                <select
                                    value={`${sortField} ${sortDir}`}
                                    onChange={(e) => {
                                        const [field, dir] = e.target.value.split(' ');
                                        setSortField(field as SortField);
                                        setSortDir(dir as SortDirection);
                                    }}
                                >
                                    {SORT_FIELDS.flatMap(({ value, label }) => (['desc', 'asc'] as const).map((dir) => (
                                        <option key={value + dir} value={`${value} ${dir}`}>{label} {dir === 'desc' ? '↓' : '↑'}</option>
                                    )))}
                                </select>
                            </label>
                        )}
                    </div>

                    {stacked && !openInRow && report}

                    {filtered.length > 0 ? (
                        <table className="list">
                            <thead>
                                <tr>
                                    <SortHeader field="userId" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                                    <SortHeader field="riskScore" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                                    <th className="col-factor">Top Factor</th>
                                    <SortHeader field="lastActive" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                                    <SortHeader field="segment" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((user) => {
                                    const { score, topFactors } = user.riskScore;
                                    const open = user === selected;
                                    return (
                                        <React.Fragment key={user.userId}>
                                            <tr className={open ? 'open' : ''} onClick={() => select(user.userId)}>
                                                <td className="col-userId font-mono">
                                                    {/* The row click is mouse only; the link serves keyboard users */}
                                                    <Link
                                                        to={`/users?user=${user.userId}`}
                                                        replace
                                                        aria-current={open || undefined}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                                                            e.preventDefault();
                                                            select(user.userId);
                                                        }}
                                                    >
                                                        {user.userId}
                                                    </Link>
                                                </td>
                                                <td className={`col-riskScore ${churnRiskLevel(score)}`}>
                                                    <div>
                                                        <strong>{Math.round(score * 100)}%</strong>
                                                        <i><b style={{ width: `${score * 100}%` }} /></i>
                                                    </div>
                                                </td>
                                                <td className="col-factor">
                                                    <div>
                                                        {topFactors[0] && <ObjectIcon feature={topFactors[0].feature} up={topFactors[0].value >= 0} size={24} />}
                                                        <span>{describeFactor(topFactors[0])}</span>
                                                    </div>
                                                </td>
                                                <td className="col-lastActive">{formatRelativeTime(user.lastActive)}</td>
                                                <td className="col-segment">{SEGMENT_LABELS[user.segment]}</td>
                                            </tr>
                                            {open && openInRow && <tr className="report-row"><td colSpan={5}>{report}</td></tr>}
                                        </React.Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    ) : (
                        <div className="nobody">
                            <svg viewBox="0 0 120 84" width="120" height="84" aria-hidden="true">
                                <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                                    <path d="M46 14V8a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v6" />
                                    <rect x="6" y="14" width="108" height="64" rx="9" />
                                    <path strokeDasharray="1 7" d="M16 25h88" />
                                </g>
                            </svg>
                            <p>{emptyMessage}</p>
                            {users.length > 0 && (
                                <button type="button" onClick={() => { setSearch(''); setSegmentFilter('all'); }}>Clear filters</button>
                            )}
                        </div>
                    )}

                    {filtered.length > limit && (
                        <button type="button" className="more" onClick={() => setLimit(limit + PAGE_SIZE)}>
                            Show {Math.min(PAGE_SIZE, filtered.length - limit)} more
                        </button>
                    )}
                </div>

                {!stacked && <aside>{report}</aside>}
            </div>
        </>
    );
};

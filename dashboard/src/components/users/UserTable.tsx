import React, { useRef, useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import { churnRiskLevel, describeFactor, formatRelativeTime } from '../../utils';
import { useMediaQuery } from '../../hooks/useCustomHooks';
import type { User, UserSegment2 } from '../../types';
import { ObjectIcon } from '../xray/objects';
import { Notice } from '../ui/Notice';
import { BagReport } from './BagReport';
import { ChurnBadge } from './ChurnBadge';
import { RiskSpread } from './RiskSpread';
import { SEGMENT_LABELS, SEGMENT_RULES } from './segments';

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
    { value: 'riskScore', label: 'Demo score' },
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
    const searchRef = useRef<HTMLInputElement>(null);
    const [highOnly, setHighOnly] = useState(false);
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
        const inScore = highOnly ? inSegment.filter(u => u.riskScore.riskLevel === 'high') : inSegment;
        return [...inScore].sort((a, b) => {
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
    }, [matchingSearch, segmentFilter, highOnly, sortField, sortDir]);

    const shown = filtered.slice(0, limit);

    const segmentLabel = SEGMENT_FILTERS.find(seg => seg.value === segmentFilter)?.label;
    const emptyMessage = users.length === 0
        ? 'No users yet'
        : matchingSearch.length === 0
            ? `No users match "${query}"`
            : highOnly
                ? 'Nobody here has a high demo score'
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
                            <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users..." aria-label="Search users" />
                        </label>
                        <div className="segments" role="group" aria-label="Segment">
                            {SEGMENT_FILTERS.map((seg) => (
                                <button key={seg.value} type="button" aria-pressed={segmentFilter === seg.value} onClick={() => setSegmentFilter(seg.value)}>
                                    {seg.label}
                                </button>
                            ))}
                        </div>
                        <label className="only-high">
                            <input type="checkbox" checked={highOnly} onChange={(e) => setHighOnly(e.target.checked)} /> High score only
                        </label>
                    </div>

                    <p className="segment-rule">
                        {segmentFilter === 'all'
                            ? <><b>Inactive</b> means: {SEGMENT_RULES.at_risk.toLowerCase()} Pick a segment to see its rule.</>
                            : <><b>{segmentLabel}:</b> {SEGMENT_RULES[segmentFilter as UserSegment2]}</>}
                    </p>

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

                    {/* Not above an empty list, where it would hide that nobody matches */}
                    {stacked && !openInRow && (!selected || filtered.includes(selected)) && report}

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
                                                        <ChurnBadge probability={score} />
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
                        <Notice
                            text={emptyMessage}
                            action={users.length > 0 && (
                                <button type="button" className="button" onClick={() => { setSearch(''); setSegmentFilter('all'); setHighOnly(false); searchRef.current?.focus(); }}>Clear filters</button>
                            )}
                        />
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

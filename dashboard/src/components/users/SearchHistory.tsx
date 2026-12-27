import React from 'react';
import { motion } from 'framer-motion';
import { Card, CardHeader, CardContent } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { formatDate } from '../../utils';
import type { UserSearchEvent } from '../../types';

interface SearchHistoryProps {
    searches: UserSearchEvent[];
}

export const SearchHistory: React.FC<SearchHistoryProps> = ({ searches }) => {
    const newestFirst = [...searches].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    return (
        <Card>
            <CardHeader>
                <h3 className="text-lg font-semibold text-[var(--text-primary)]">
                    Recent Search History
                </h3>
            </CardHeader>
            <CardContent>
                <p className="text-xs mb-2 text-[var(--text-muted)]">{searches.length === 1 ? 'Latest search' : `Latest ${searches.length} searches`}</p>
                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr className="border-b border-[var(--border-subtle)]">
                                <th className="px-2 py-2 text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-normal">Query</th>
                                <th className="hidden sm:table-cell px-2 py-2 text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-normal">Time</th>
                                <th className="hidden sm:table-cell px-2 py-2 text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-normal">Results</th>
                                <th className="px-2 py-2 text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-normal">Clicked</th>
                                <th className="px-2 py-2 text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-normal">Destination</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                            {newestFirst.map((s, i) => (
                                <motion.tr
                                    key={i}
                                    initial={{ opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: i * 0.03, duration: 0.25 }}
                                    className="transition-colors"
                                    style={{
                                        backgroundColor: !s.clicked
                                            ? 'rgba(239, 68, 68, 0.04)'
                                            : undefined,
                                    }}
                                >
                                    <td className="px-2 py-2.5 break-words text-sm text-[var(--text-primary)] font-medium">
                                        {s.query}
                                        <span className="block sm:hidden text-xs text-[var(--text-muted)]">
                                            {formatDate(s.timestamp)} · {s.resultsCount} results
                                        </span>
                                    </td>
                                    <td className="hidden sm:table-cell px-2 py-2.5 break-words text-sm text-[var(--text-secondary)]">
                                        {formatDate(s.timestamp)}
                                    </td>
                                    <td className="hidden sm:table-cell px-2 py-2.5 break-words text-sm text-[var(--text-secondary)] tabular-nums">
                                        {s.resultsCount}
                                    </td>
                                    <td className="px-2 py-2.5">
                                        <Badge variant={s.clicked ? 'success' : 'error'} size="sm">
                                            {s.clicked ? 'Yes' : 'No'}
                                        </Badge>
                                    </td>
                                    <td className="px-2 py-2.5 break-words text-sm text-[var(--text-secondary)]">
                                        {s.destination || '\u2014'}
                                    </td>
                                </motion.tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </CardContent>
        </Card>
    );
};

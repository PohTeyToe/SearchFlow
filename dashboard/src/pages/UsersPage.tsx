import React from 'react';
import { MainLayout } from '../components/layout';
import { UserTable } from '../components/users/UserTable';
import { useQuery } from '@tanstack/react-query';
import { mockApi } from '../services';
import { SkeletonTable } from '../components/ui';
import { formatShare } from '../utils';
import { Users, AlertTriangle, TrendingDown } from 'lucide-react';
import { GradientBorder } from '../components/effects/GradientBorder';
import { MetricNumber } from '../components/motion/MetricNumber';

export const UsersPage: React.FC = () => {
    const { data: users } = useQuery({
        queryKey: ['users'],
        queryFn: () => mockApi.getUsers(),
    });

    const totalUsers = users?.length || 0;
    const highRiskCount = users?.filter(u => u.riskScore.riskLevel === 'high').length || 0;
    const avgChurn = users && totalUsers > 0
        ? users.reduce((sum, u) => sum + u.riskScore.score, 0) / totalUsers
        : 0;

    return (
        <MainLayout
            title="Users"
            subtitle="Activity over the last 60 days"
        >
            <p className="mb-4 text-sm text-[var(--text-secondary)]">
                A high demo score starts at 70 pts and uses idle days and unclicked searches. Inactive means a past booking and over 30 days away.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                <GradientBorder className="rounded-xl">
                    <div
                        className="h-full rounded-xl p-5"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                    >
                        <div className="flex items-start justify-between">
                            <div>
                                <p
                                    className="text-sm font-medium"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    Total Users
                                </p>
                                <div className="mt-1">
                                    <MetricNumber
                                        value={users?.length}
                                        className="text-3xl font-bold"
                                    />
                                </div>
                            </div>
                            <div
                                className="w-10 h-10 rounded-lg flex items-center justify-center"
                                style={{ backgroundColor: 'var(--accent-subtle)' }}
                            >
                                <Users className="w-5 h-5" style={{ color: 'var(--accent)' }} />
                            </div>
                        </div>
                    </div>
                </GradientBorder>

                <GradientBorder className="rounded-xl">
                    <div
                        className="h-full rounded-xl p-5"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                    >
                        <div className="flex items-start justify-between">
                            <div>
                                <p
                                    className="text-sm font-medium"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    High demo score
                                </p>
                                <div className="mt-1">
                                    <MetricNumber
                                        value={users && highRiskCount}
                                        className="text-3xl font-bold"
                                    />
                                </div>
                                <p
                                    className="text-xs mt-1"
                                    style={{ color: 'var(--text-muted)' }}
                                >
                                    {formatShare(highRiskCount, totalUsers, 0)} of total
                                </p>
                            </div>
                            <div
                                className="w-10 h-10 rounded-lg flex items-center justify-center"
                                style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)' }}
                            >
                                <AlertTriangle className="w-5 h-5" style={{ color: 'var(--danger)' }} />
                            </div>
                        </div>
                    </div>
                </GradientBorder>

                <GradientBorder className="rounded-xl">
                    <div
                        className="h-full rounded-xl p-5"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                    >
                        <div className="flex items-start justify-between">
                            <div>
                                <p
                                    className="text-sm font-medium"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    Average demo score
                                </p>
                                <div className="mt-1 flex items-baseline gap-1">
                                    {totalUsers > 0 ? (
                                        <>
                                            <MetricNumber
                                                value={Math.round(avgChurn * 100)}
                                                className="text-3xl font-bold"
                                            />
                                            <span
                                                className="text-xl font-bold"
                                                style={{ color: 'var(--text-muted)' }}
                                            >
                                                pts
                                            </span>
                                        </>
                                    ) : <span className="text-3xl font-bold">—</span>}
                                </div>
                            </div>
                            <div
                                className="w-10 h-10 rounded-lg flex items-center justify-center"
                                style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)' }}
                            >
                                <TrendingDown className="w-5 h-5" style={{ color: 'var(--warning)' }} />
                            </div>
                        </div>
                    </div>
                </GradientBorder>
            </div>

            {/* User table */}
            {users ? (
                <UserTable users={users} />
            ) : (
                <SkeletonTable />
            )}
        </MainLayout>
    );
};

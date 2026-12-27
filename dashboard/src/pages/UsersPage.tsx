import React from 'react';
import { MainLayout } from '../components/layout';
import { UserTable } from '../components/users/UserTable';
import { useQuery } from '@tanstack/react-query';
import { mockApi } from '../services';
import { formatShare } from '../utils';
import { MetricNumber } from '../components/motion/MetricNumber';

export const UsersPage: React.FC = () => {
    const { data: users, isError, refetch } = useQuery({
        queryKey: ['users'],
        queryFn: () => mockApi.getUsers(),
    });

    const totalUsers = users?.length || 0;
    const highRiskCount = users?.filter(u => u.riskScore.riskLevel === 'high').length || 0;
    const avgChurn = users && totalUsers > 0
        ? users.reduce((sum, u) => sum + u.riskScore.score, 0) / totalUsers
        : undefined;

    return (
        <MainLayout
            title="Users"
            subtitle="Activity over the last 60 days"
            figures={
                <div className="figures">
                    <p><span className="label">Total Users</span><strong><MetricNumber value={users?.length} /></strong></p>
                    <p>
                        <span className="label">High Risk Users</span>
                        <strong><MetricNumber value={users && highRiskCount} /></strong>
                        <small>{formatShare(highRiskCount, totalUsers, 0)} of total</small>
                    </p>
                    <p>
                        <span className="label">Avg Demo Score</span>
                        <strong><MetricNumber value={avgChurn} format={(n) => `${Math.round(n * 100)}%`} /></strong>
                    </p>
                </div>
            }
        >
            {users && <UserTable users={users} />}
            {!users && isError && (
                <div className="nobody" role="alert">
                    <p>The list of users could not be loaded.</p>
                    <button type="button" onClick={() => refetch()}>Try again</button>
                </div>
            )}
            {!users && !isError && (
                <div className="loading" role="status">
                    <span className="sr-only">Loading users</span>
                    {Array.from({ length: 9 }, (_, i) => <i key={i} />)}
                </div>
            )}
        </MainLayout>
    );
};

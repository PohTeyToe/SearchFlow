import React from 'react';
import { MainLayout } from '../components/layout';
import { LoadingRows, Notice } from '../components/ui/Notice';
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
            picture="people"
            subtitle="Activity over the last 60 days"
            figures={
                <div className="figures">
                    <p><span className="label">Total Users</span><strong><MetricNumber value={users?.length} /></strong></p>
                    <p>
                        <span className="label">High demo score</span>
                        <strong><MetricNumber value={users && highRiskCount} /></strong>
                        <small>{formatShare(highRiskCount, totalUsers, 0)} of total</small>
                    </p>
                    <p>
                        <span className="label">Average demo score</span>
                        <strong><MetricNumber value={avgChurn} format={(n) => `${Math.round(n * 100)} pts`} /></strong>
                    </p>
                </div>
            }
        >
            {users && <UserTable users={users} />}
            {!users && isError && (
                <Notice alert text="The list of users could not be loaded." action={<button type="button" className="button" onClick={() => refetch()}>Try again</button>} />
            )}
            {!users && !isError && (
                <LoadingRows label="Loading users" />
            )}
        </MainLayout>
    );
};

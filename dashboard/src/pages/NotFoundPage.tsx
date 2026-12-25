import React from 'react';
import { Link } from 'react-router-dom';
import { MainLayout } from '../components/layout';

export const NotFoundPage: React.FC = () => (
    <MainLayout title="Page not found">
        <div className="py-16 text-center">
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
                There is no page at this address.
            </p>
            <Link to="/" className="text-sm font-medium" style={{ color: 'var(--accent)' }}>
                Go to the dashboard
            </Link>
        </div>
    </MainLayout>
);

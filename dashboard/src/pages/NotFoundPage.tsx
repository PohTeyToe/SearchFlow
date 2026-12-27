import React from 'react';
import { Link } from 'react-router-dom';
import { MainLayout } from '../components/layout';
import { BagOutside } from '../components/xray/Bag';

export const NotFoundPage: React.FC = () => (
    <MainLayout title="Page not found" picture="lost">
        <div className="lost">
            <div className="lost-belt"><BagOutside id="404" hotel="Lisbon" nights={0} guests={0} /></div>
            <h2>This bag has no owner</h2>
            <p className="lead">There is no page at this address.</p>
            <Link to="/" className="button main">Go to the dashboard</Link>
        </div>
    </MainLayout>
);

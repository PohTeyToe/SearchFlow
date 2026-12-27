import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { User } from '../../types';
import { formatRelativeTime } from '../../utils';
import { BagInside } from '../xray/Bag';
import { ObjectIcon } from '../xray/objects';
import { BAG, packBag } from '../xray/pack';
import { ReasonTags, points } from '../xray/ReasonTags';
import { ScoreStrip } from '../xray/ScoreStrip';
import { ScoreExplanation } from './ScoreExplanation';
import { SEGMENT_LABELS } from './segments';

/** One person's score: the bag, the sum and every reason, all pointing at each other */
export const BagReport: React.FC<{ user: User }> = ({ user }) => {
    const { score, baseValue, topFactors: factors } = user.riskScore;
    const [active, setActive] = useState<string>();
    const screenRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);

    useLayoutEffect(() => {
        const screen = screenRef.current;
        if (!screen) return;
        const fit = () => setWidth(screen.clientWidth);
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(screen);
        return () => observer.disconnect();
    }, []);

    const packed = useMemo(() => packBag(user.userId, factors), [user.userId, factors]);
    // One scale for both directions: the axis stands where the longest bars on each side just fit
    const most = Math.max(0, ...factors.map((f) => f.value));
    const least = Math.max(0, ...factors.map((f) => -f.value));
    const span = Math.max(0.01, most + least);
    const axis = (least / span) * 100;
    const unit = width / BAG.w;

    return (
        <article className="report" aria-label={`Demo score of ${user.userId}`}>
            <header className="machine-top">
                <p>
                    <strong className="font-mono">{user.userId}</strong>
                    <span>{SEGMENT_LABELS[user.segment]} · last active {formatRelativeTime(user.lastActive)}</span>
                </p>
                <p className="machine-score">
                    <strong>{Math.round(score * 100)}<small>%</small></strong>
                    <span>demo risk score</span>
                </p>
            </header>
            <div className="report-body">
                <div className="screen" ref={screenRef}>
                    <BagInside id={user.userId} packed={packed} active={active} onActive={setActive} />
                    {width > 0 && active && (
                        <ReasonTags packed={packed} unit={unit} left={0} top={0} width={width} height={BAG.h * unit} active={active} />
                    )}
                </div>
                <ScoreStrip base={baseValue} final={score} factors={factors} high={0.7} active={active} onActive={setActive} />

                <ol className="reasons" onPointerLeave={() => setActive(undefined)}>
                    {factors.map((f) => {
                        const up = f.value >= 0;
                        return (
                            <li
                                key={f.feature}
                                className={active === f.feature ? 'on' : ''}
                                onPointerMove={(e) => e.pointerType === 'mouse' && setActive(f.feature)}
                                onClick={() => setActive(f.feature)}
                            >
                                <ObjectIcon feature={f.feature} up={up} size={34} />
                                <span>{f.featureLabel}</span>
                                <i className={up ? 'up' : 'down'} style={{ '--axis': `${axis}%` } as React.CSSProperties}>
                                    <b style={{ width: `${(Math.abs(f.value) / span) * 100}%` }} />
                                </i>
                                <strong className={up ? 'up' : 'down'}>{points(f.value, 0)}</strong>
                            </li>
                        );
                    })}
                </ol>
                <p className="report-note">A plain rule on demo activity, not a prediction that someone will cancel.</p>
                <ScoreExplanation key={user.userId} factors={factors} />
                <Link className="report-link" to={`/users/${user.userId}`}>Full profile of {user.userId}</Link>
            </div>
        </article>
    );
};

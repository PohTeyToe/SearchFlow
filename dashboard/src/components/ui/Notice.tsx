import React from 'react';

interface NoticeProps {
    text: React.ReactNode;
    action?: React.ReactNode;
    alert?: boolean;
}

/** An empty case with a line of text: nothing here, or nothing could be loaded */
export const Notice: React.FC<NoticeProps> = ({ text, action, alert }) => (
    <div className="notice" role={alert ? 'alert' : undefined}>
        <svg viewBox="0 0 120 84" width="120" height="84" aria-hidden="true">
            <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                <path d="M46 14V8a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v6" />
                <rect x="6" y="14" width="108" height="64" rx="9" />
                {alert ? <path d="m46 36 28 24M74 36 46 60" /> : <path strokeDasharray="1 7" d="M16 25h88" />}
            </g>
        </svg>
        <p>{text}</p>
        {action}
    </div>
);

export const LoadingRows: React.FC<{ label: string; rows?: number }> = ({ label, rows = 8 }) => (
    <div className="loading" role="status">
        <span className="sr-only">{label}</span>
        {Array.from({ length: rows }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}
    </div>
);

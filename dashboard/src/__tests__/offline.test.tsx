import { it, expect, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import App from '../App';

afterEach(() => onlineManager.setOnline(true));

it('loads the sample data while the browser is offline', async () => {
    onlineManager.setOnline(false);
    window.history.pushState({}, '', '/users');
    render(<App />);
    expect(await screen.findByText(/of 400 users/, {}, { timeout: 5000 })).toBeInTheDocument();
});

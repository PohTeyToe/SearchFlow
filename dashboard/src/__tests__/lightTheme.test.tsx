import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import colors from 'tailwindcss/colors';
import { Badge } from '../components/ui/Badge';
import { ChurnBadge } from '../components/users/ChurnBadge';

// WCAG AA for normal-size text
const MIN_CONTRAST = 4.5;

const css = readFileSync('src/styles/tokens.css', 'utf8');
const lightBlock = css.split(':root:not(.dark) {')[1].split('}')[0];
const light = Object.fromEntries(
    [...lightBlock.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex])
);
const palette = colors as unknown as Record<string, Record<string, string>>;
const surfaces = ['--bg-canvas', '--bg-card', '--bg-card-hover'];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const luminance = (color: number[]) => {
    const [r, g, b] = color.map((channel) => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: number[], b: number[]) => {
    const [darker, lighter] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (lighter + 0.05) / (darker + 0.05);
};

/** Lowest contrast of a pill's light-theme text on its own tint, across the surfaces it can sit on */
function pillContrast(className: string) {
    const [, textColor, textShade] = className.match(/(?:^|\s)text-([a-z]+)-(\d+)/)!;
    const [, tintColor, tintShade, percent] = className.match(/(?:^|\s)bg-([a-z]+)-(\d+)\/(\d+)/)!;
    const alpha = Number(percent) / 100;
    const text = rgb(palette[textColor][textShade]);
    const tint = rgb(palette[tintColor][tintShade]);
    return Math.min(...surfaces.map((surface) => {
        const base = rgb(light[surface]);
        return contrast(text, tint.map((c, i) => c * alpha + base[i] * (1 - alpha)));
    }));
}

describe('light theme text contrast', () => {
    it.each([
        '--text-primary', '--text-secondary', '--text-muted', '--accent',
        '--success-text', '--warning-text', '--danger-text',
    ])('%s is readable on every surface', (token) => {
        for (const surface of surfaces) {
            expect(contrast(rgb(light[token]), rgb(light[surface])), surface).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
    });

    it.each(['default', 'success', 'warning', 'error', 'info'] as const)('%s badge is readable and keeps its dark color', (variant) => {
        const { container } = render(<Badge variant={variant}>Label</Badge>);
        const { className } = container.firstElementChild!;
        expect(pillContrast(className)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        expect(className).toMatch(/dark:text-[a-z]+-500/);
    });

    it.each([0.1, 0.5, 0.9])('demo score badge at %s is readable in both themes', (probability) => {
        const { container } = render(<ChurnBadge probability={probability} />);
        const { className } = container.firstElementChild!;
        expect(pillContrast(className)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        const [, color, shade] = className.match(/dark:text-([a-z]+)-(\d+)/)!;
        const darkBlock = css.split(':root {')[1].split('}')[0];
        for (const surface of surfaces) {
            const hex = darkBlock.match(new RegExp(`${surface}: (#[0-9a-f]{6});`))![1];
            expect(contrast(rgb(palette[color][shade]), rgb(hex)), surface).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
    });
});

describe('dark theme', () => {
    it('uses the unchanged semantic colors for text', () => {
        const darkBlock = css.split(':root {')[1].split('}')[0];
        for (const name of ['success', 'warning', 'danger']) {
            expect(darkBlock).toContain(`--${name}-text: var(--${name});`);
        }
    });
});

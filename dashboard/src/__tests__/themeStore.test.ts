import { describe, it, expect, beforeEach } from 'vitest';
import { useThemeStore } from '../stores/themeStore';

describe('themeStore', () => {
  beforeEach(() => {
    // Reset store state between tests
    useThemeStore.setState({
      theme: 'system',
      resolvedTheme: 'light',
    });
  });

  it('starts in the light theme for someone who never chose one', () => {
    // The state before any test or visitor touched it
    expect(useThemeStore.getInitialState()).toMatchObject({ theme: 'light', resolvedTheme: 'light' });
  });

  it('setTheme updates theme and resolvedTheme', () => {
    useThemeStore.getState().setTheme('dark');
    const state = useThemeStore.getState();
    expect(state.theme).toBe('dark');
    expect(state.resolvedTheme).toBe('dark');
  });

  it('toggleTheme flips between light and dark', () => {
    useThemeStore.getState().setTheme('light');
    expect(useThemeStore.getState().resolvedTheme).toBe('light');

    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().resolvedTheme).toBe('dark');
  });
});

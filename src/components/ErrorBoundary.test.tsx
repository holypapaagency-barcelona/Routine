// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

const Boom = ({ msg }: { msg: string }): never => { throw new Error(msg); };

describe('ErrorBoundary: без білого екрана', () => {
  it('збій вкладки — зрозуміле повідомлення й кнопка перезавантаження, решта додатка живе', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<div><p>НАВІГАЦІЯ</p><ErrorBoundary><Boom msg="зламалось" /></ErrorBoundary></div>);
    expect(screen.getByText('Вкладка не відкрилась')).toBeTruthy();
    expect(screen.getByText('зламалось')).toBeTruthy();
    expect(screen.getByText('НАВІГАЦІЯ')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Перезавантажити' })).toBeTruthy();
  });
  it('застарілий модуль після деплою — одне автоматичне перезавантаження (не цикл)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistrations: async () => [] } });
    sessionStorage.clear();
    render(<ErrorBoundary><Boom msg="Failed to fetch dynamically imported module" /></ErrorBoundary>);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    render(<ErrorBoundary><Boom msg="Failed to fetch dynamically imported module" /></ErrorBoundary>);
    await new Promise((r) => setTimeout(r, 10));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

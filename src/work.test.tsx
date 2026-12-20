// @vitest-environment happy-dom
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CalendarProvider, useCalendar } from './calendar';
import { CalendarView } from './components/CalendarView';
import { LabView } from './components/LabView';
import { VdmView } from './components/VdmView';
import { LabProvider, useLab } from './lab';
import { addDays, today } from './lib/date';
import { forgetToken } from './lib/drive';
import { StoreProvider, useStore } from './store';
import { mockGoogle, mockHttp, status } from './test/http';
import { VdmProvider, useVdm } from './vdm';

const td = today();
beforeEach(() => { forgetToken(); mockGoogle(); });

describe('Work → Календар (перегляд основного календаря)', () => {
  const setup = () => {
    localStorage.setItem('routine.sync.v1', JSON.stringify({ clientId: 'cid' }));
    localStorage.setItem('routine.cal.v1', JSON.stringify({ enabled: true, days: 30 }));
  };
  const events = { items: [
    { id: 'e1', status: 'confirmed', summary: 'Стоматолог', start: { dateTime: `${td}T09:00:00` }, end: { dateTime: `${td}T10:00:00` } },
    { id: 'e2', status: 'confirmed', summary: 'Відпустка', start: { date: td }, end: { date: addDays(td, 2) } },
    { id: 'e3', status: 'cancelled', summary: 'Скасовано', start: { date: td }, end: { date: addDays(td, 1) } },
  ] };
  const view = () => render(<StoreProvider><CalendarProvider><CalendarView onOpenSettings={() => {}} /></CalendarProvider></StoreProvider>);

  it('не підключено — підказка відкрити «Ще»', () => {
    view();
    expect(screen.getByText('Google Календар не підключено')).toBeTruthy();
  });
  it('показує події тижня (скасовані — ні), багатоденні — у кожному дні; перемикання на день і місяць', async () => {
    setup();
    mockHttp([['GET', /calendars\/primary\/events/, events], ['*', /./, { items: [] }]]);
    view();
    expect(await screen.findByText('Стоматолог')).toBeTruthy();
    expect(screen.getByText('09:00–10:00')).toBeTruthy();
    expect(screen.getAllByText('Відпустка').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Скасовано')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'День' }));
    expect(await screen.findByText('Стоматолог')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Місяць' }));
    expect(await screen.findByLabelText(new RegExp(`подій 2$`))).toBeTruthy();
  });
  it('помилка Google — повідомлення, а не порожній чи білий екран', async () => {
    setup();
    mockHttp([['*', /calendars/, status(500)]]);
    view();
    expect(await screen.findByText(/Google: помилка 500/)).toBeTruthy();
  });
});

describe('CalendarProvider: синхронізація', () => {
  it('увімкнення: події з календаря стають справами; вимкнення з очищенням видаляє наші події', async () => {
    localStorage.setItem('routine.sync.v1', JSON.stringify({ clientId: 'cid' }));
    const seen = mockHttp([
      ['GET', /privateExtendedProperty/, { items: [{ id: 'ours' }] }],
      ['GET', /calendars\/primary\/events/, { items: [{ id: 'f1', status: 'confirmed', summary: 'Нарада', updated: new Date(5).toISOString(), start: { dateTime: `${addDays(td, 1)}T10:00:00Z` }, end: { dateTime: `${addDays(td, 1)}T11:00:00Z` } }] }],
      ['PUT', /events/, {}],
      ['DELETE', /events\/ours/, null],
    ]);
    const { result } = renderHook(() => ({ cal: useCalendar(), store: useStore() }), { wrapper: ({ children }: { children: ReactNode }) => <StoreProvider><CalendarProvider>{children}</CalendarProvider></StoreProvider> });
    act(() => result.current.cal.enable());
    await waitFor(() => expect(result.current.store.data.items.some((i) => i.id === 'gcal-f1')).toBe(true));
    await waitFor(() => expect(result.current.cal.status).toBe('idle'));
    expect(result.current.cal.last?.imported).toBe(1);
    await act(() => result.current.cal.disable(true));
    expect(seen.some((s) => s.method === 'DELETE' && s.url.endsWith('/ours'))).toBe(true);
    expect(result.current.cal.status).toBe('off');
  });
});

describe('Work → Val del Mar', () => {
  const inbox = {
    messages: [{ id: 'm1', form: 'commission', name: 'Ольга', email: 'o@example.com', lang: 'uk', fields: { idea: 'Портрет' }, at: '2026-01-02T10:00:00Z' }],
    orders: [{ id: 7, number: '1007', status: 'processing', status_name: 'Обробляється', total: 120, currency: 'EUR', date: '2026-01-02T10:00:00Z', name: 'Іван', email: 'i@example.com', country: 'ES', payment: 'Card', items: ['Картина'], admin_url: 'https://site/wp-admin' }],
  };
  const view = () => render(<VdmProvider><VdmView /></VdmProvider>);

  it('без токена — форма налаштування; після збереження — замовлення й звернення', async () => {
    const seen = mockHttp([['GET', /wp-json\/vdm\/v1\/inbox/, inbox]]);
    view();
    fireEvent.change(screen.getByLabelText('Токен'), { target: { value: 'sekret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText(/№1007 · 120 €/)).toBeTruthy();
    expect(seen[0]!.url).toContain('key=sekret');
    fireEvent.click(screen.getByRole('tab', { name: /Звернення/ }));
    expect(screen.getByText('Портрет')).toBeTruthy();
  });
  it('перший запуск — уся історія «бачена»; нове пізніше — бейдж', async () => {
    localStorage.setItem('routine.vdm.v1', JSON.stringify({ siteUrl: 'https://site', token: 't' }));
    let round = 0;
    mockHttp([['GET', /inbox/, () => (++round === 1 ? inbox : { ...inbox, orders: [...inbox.orders, { ...inbox.orders[0]!, id: 8, number: '1008' }] })]]);
    const { result } = renderHook(() => useVdm(), { wrapper: ({ children }: { children: ReactNode }) => <VdmProvider>{children}</VdmProvider> });
    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.unseen).toBe(0);
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.unseen).toBe(1));
  });
  it('неправильний токен (403) — «Доступ відхилено» з підказкою', async () => {
    localStorage.setItem('routine.vdm.v1', JSON.stringify({ siteUrl: 'https://site', token: 'bad' }));
    mockHttp([['GET', /inbox/, status(403)]]);
    view();
    expect(await screen.findByText(/Доступ відхилено/)).toBeTruthy();
  });
});

describe('Work → Laboratory', () => {
  const list = { items: [{ id: 'stock:1', level: 'critical', title: 'Закінчується тютюн', body: 'A: 50 г' }, { id: 'integrity:2', level: 'warning', title: 'Зв’язок міксу', body: 'B' }], infusions: [{ id: 1, name: 'Настоянка', start: '2026-01-01', days: 10, end: '2026-01-11', left: 3 }] };
  it('локальний notifier: заміси з настоюваннями, склад з критичним бейджем', async () => {
    mockHttp([['GET', /127\.0\.0\.1:8502\/notifications/, list]]);
    render(<LabProvider><LabView /></LabProvider>);
    expect(await screen.findByText('Настоянка')).toBeTruthy();
    expect(screen.getByText('ще 3 дн.')).toBeTruthy();
    expect(screen.getByText('Зв’язок міксу')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Склад/ }));
    expect(screen.getByText('Закінчується тютюн')).toBeTruthy();
  });
  it('notifier недоступний — резерв із Google Drive (список, опублікований макбуком)', async () => {
    localStorage.setItem('routine.sync.v1', JSON.stringify({ enabled: true, clientId: 'cid' }));
    mockHttp([
      ['GET', /127\.0\.0\.1/, () => { throw new TypeError('connection refused'); }], // notifier вимкнено
      ['GET', /files\?spaces=appDataFolder/, { files: [{ id: 'relay' }] }],
      ['GET', /files\/relay\?alt=media/, { generated: 123, ...list }],
    ]);
    const { result } = renderHook(() => useLab(), { wrapper: ({ children }: { children: ReactNode }) => <LabProvider>{children}</LabProvider> });
    await waitFor(() => expect(result.current.source).toBe('drive'));
    expect(result.current.critical).toBe(1);
  });
  it('нічого не доступно — зрозуміле пояснення, що робити', async () => {
    mockHttp([['*', /./, () => { throw new TypeError('offline'); }]]);
    render(<LabProvider><LabView /></LabProvider>);
    expect(await screen.findByText(/Сервер сповіщень недоступний/)).toBeTruthy();
  });
});

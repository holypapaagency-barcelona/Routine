// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { CalendarProvider } from './calendar';
import { LabProvider } from './lab';
import { addDays, minToTime, nowTime, startOfWeek, timeToMin, today } from './lib/date';
import { StoreProvider } from './store';
import { SyncProvider } from './sync';
import { TrelloProvider } from './trello';
import { VdmProvider } from './vdm';

const renderApp = () => render(<StoreProvider><SyncProvider><CalendarProvider><TrelloProvider><LabProvider><VdmProvider><App /></VdmProvider></LabProvider></TrelloProvider></CalendarProvider></SyncProvider></StoreProvider>);
const td = today();
const seed = (items: object[], overrides: object = {}) => localStorage.setItem('routine.v1', JSON.stringify({ version: 1, items, overrides, deleted: {} }));
const task = (p: object = {}) => ({ id: 't', title: 'Звіт', category: 'work', startDate: td, recurrence: { type: 'daily' }, durationMin: 30, remindBefore: 10, ...p });
const stored = () => JSON.parse(localStorage.getItem('routine.v1')!);

describe('сценарії: нагадування й картка справи', () => {
  it('справа за 3 хв (нагадування за 5) — відкривається вікно «Почати / Завершити»', async () => {
    const start = minToTime(timeToMin(nowTime()) + 3);
    if (start < nowTime()) return; // перехід через північ — сценарій неможливий, пропускаємо
    seed([task({ time: start })]);
    renderApp();
    const dlg = await screen.findByRole('dialog', { name: '🔔 Нагадування' });
    expect(within(dlg).getByText('Звіт')).toBeTruthy();
    fireEvent.click(within(dlg).getByRole('button', { name: /Завершити/ }));
    expect(stored().overrides[`t|${td}`].status).toBe('done');
  });

  it('картка справи: статус, новий час, перенесення на завтра', () => {
    seed([task({ time: '23:58', remindBefore: null })]);
    renderApp();
    fireEvent.click(screen.getByText('Звіт'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Пропущено/ }));
    expect(screen.getByText('пропущено')).toBeTruthy();
    fireEvent.click(screen.getByText('Звіт'));
    const dlg = within(screen.getByRole('dialog'));
    fireEvent.change(dlg.getByLabelText('Час'), { target: { value: '07:15' } });
    fireEvent.click(dlg.getByRole('button', { name: 'Зберегти' }));
    expect(stored().overrides[`t|${td}`].time).toBe('07:15');
    fireEvent.click(screen.getByText('Звіт'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '→ Завтра' }));
    expect(stored().overrides[`t|${td}`].moveTo.date).toBe(addDays(td, 1));
  });

  it('«Невиконані → завтра» переносить лише невиконані', () => {
    seed([task({ id: 'a', title: 'Перша', time: '23:50', remindBefore: null }), task({ id: 'b', title: 'Друга', time: '23:51', remindBefore: null })], { [`b|${td}`]: { status: 'done' } });
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Невиконані → завтра' }));
    expect(stored().overrides[`a|${td}`].moveTo.date).toBe(addDays(td, 1));
    expect(stored().overrides[`b|${td}`].moveTo).toBeUndefined();
  });
});

describe('сценарії: «Ще»', () => {
  it('тема: темна вмикається й запамʼятовується', () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Ще/ }));
    fireEvent.click(screen.getByRole('tab', { name: /Темна/ }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('routine.theme')).toBe('dark');
  });
  it('імпорт пошкодженого файла — повідомлення, дані не змінюються', async () => {
    seed([task()]);
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Ще/ }));
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File(['{"version":2}'], 'bad.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('Непідтримувана версія даних')).toBeTruthy();
    expect(stored().items.some((i: { id: string }) => i.id === 't')).toBe(true);
  });
  it('імпорт коректного файла замінює дані', async () => {
    seed([task()]);
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Ще/ }));
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([JSON.stringify({ version: 1, items: [task({ id: 'n', title: 'Нова' })], overrides: {} })], 'ok.json')] } });
    expect(await screen.findByText('Дані імпортовано.')).toBeTruthy();
    await waitFor(() => expect(stored().items.map((i: { id: string }) => i.id)).toContain('n'));
    expect(stored().deleted.t).toBeTypeOf('number');
  });
});

describe('сценарії: «Прогрес» за календарними періодами', () => {
  it('День — лише сьогодні; Тиждень і Місяць — поточні календарні тиждень і місяць', async () => {
    const yesterday = addDays(td, -1);
    // Учора виконано на 100%, сьогодні — не виконано: «День» має показати 0%, а не середнє за кілька днів.
    seed([task({ startDate: yesterday, time: '00:01', remindBefore: null })], { [`t|${yesterday}`]: { status: 'done' } });
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Прогрес/ }));
    expect(await screen.findByText(/^Сьогодні, /)).toBeTruthy();
    const tile = () => screen.getByText(/^Обрані справи · /).previousSibling!.textContent;
    expect(tile()).toBe('0%');
    fireEvent.click(screen.getByRole('tab', { name: 'Тиждень' }));
    expect(screen.getByText(/^Тиждень: /)).toBeTruthy();
    const sameWeek = startOfWeek(yesterday) === startOfWeek(td);
    expect(tile()).toBe(sameWeek ? '50%' : '0%'); // учора в цьому тижні — рахується
    fireEvent.click(screen.getByRole('tab', { name: 'Місяць' }));
    expect(screen.getByText(new RegExp(` ${td.slice(0, 4)}$`))).toBeTruthy();
    expect(tile()).toBe(yesterday.slice(0, 7) === td.slice(0, 7) ? '50%' : '0%');
  });
});

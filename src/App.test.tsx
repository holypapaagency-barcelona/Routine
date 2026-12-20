// @vitest-environment happy-dom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { CalendarProvider } from './calendar';
import { LabProvider } from './lab';
import { StoreProvider } from './store';
import { SyncProvider } from './sync';
import { TrelloProvider } from './trello';
import { VdmProvider } from './vdm';

/** Увесь додаток, як у main.tsx (без екрана входу: у тестах він вимкнений). */
const renderApp = () => render(
  <StoreProvider><SyncProvider><CalendarProvider><TrelloProvider><LabProvider><VdmProvider><App /></VdmProvider></LabProvider></TrelloProvider></CalendarProvider></SyncProvider></StoreProvider>,
);
const picksList = () => within(screen.getByRole('region', { name: 'Рутини на вибір' }));
const startPick = (title: string) => {
  fireEvent.click(picksList().getByLabelText(`Обрати на цей день: ${title}`));
  fireEvent.click(within(screen.getByRole('dialog', { name: '🔔 Нагадування' })).getByRole('button', { name: /Почати/ }));
};
const timerBars = () => screen.queryAllByRole('button', { name: 'Завершити' });

describe('Routine VdM: сценарії користувача', () => {
  it('відкривається на Routine → День з нумерованим списком рутин за алфавітом', () => {
    renderApp();
    expect(screen.getByRole('button', { name: /Routine/ }).getAttribute('aria-current')).toBe('true');
    const names = picksList().getAllByRole('checkbox').map((c) => c.getAttribute('aria-label')!.replace('Обрати на цей день: ', ''));
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'uk')));
    expect(picksList().getAllByText(/^\d+\.$/).map((n) => n.textContent)).toEqual(names.map((_, i) => `${i + 1}. `));
  });

  it('кілька рутин одночасно: два таймери, «Завершити» зупиняє лише свій і закриває справу', () => {
    renderApp();
    startPick('Читання');
    startPick('Дихання');
    expect(timerBars()).toHaveLength(2);
    act(() => fireEvent.click(timerBars()[0]!)); // перший запущений — «Читання»
    expect(timerBars()).toHaveLength(1);
    expect(picksList().getByLabelText('Обрати на цей день: Читання')).toHaveProperty('disabled', true); // виконано → заблоковано
    expect(JSON.parse(localStorage.getItem('routine.timers.v1')!)).toHaveLength(1);
  });

  it('нова рутина «на вибір»: без назви зберегти не можна; після збереження — у списку на своєму місці', () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: '＋ Рутина' }));
    const form = within(screen.getByRole('dialog', { name: 'Нова справа' }));
    expect(form.getByRole('button', { name: 'Зберегти' })).toHaveProperty('disabled', true);
    fireEvent.change(form.getByPlaceholderText('Наприклад: Пробіжка'), { target: { value: 'Йога' } });
    fireEvent.click(form.getByRole('button', { name: 'Зберегти' }));
    const names = picksList().getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'));
    expect(names).toContain('Обрати на цей день: Йога');
    expect(names.indexOf('Обрати на цей день: Йога')).toBeLessThan(names.indexOf('Обрати на цей день: Ліплення'));
  });

  it('«Ще»: «Нагадати за» перевіряє значення й зберігає коректне', () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Ще/ }));
    const input = screen.getByLabelText('За скільки хвилин нагадувати');
    fireEvent.change(input, { target: { value: '2000' } });
    expect(screen.getByText('Ціле число 0–1440.')).toBeTruthy();
    fireEvent.change(input, { target: { value: '15' } });
    expect(localStorage.getItem('routine.remind.lead')).toBe('15');
    expect(screen.queryByText('Ціле число 0–1440.')).toBeNull();
  });

  it('«Ще»: коридор сповіщень не приймає кінець раніше за початок', () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Ще/ }));
    fireEvent.change(screen.getByLabelText('Кінець коридору сповіщень'), { target: { value: '07:00' } });
    expect(screen.getByText(/Початок має бути раніше/)).toBeTruthy();
    expect(localStorage.getItem('routine.notify.window')).toBeNull();
  });

  it('Work: Laboratory за замовчанням; без notifier — зрозумілий стан, а не білий екран; Trello просить підключення', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Work/ }));
    expect(screen.getByRole('tab', { name: /Laboratory VdM/ }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByText(/Недоступно/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Trello/ }));
    expect(screen.getAllByText(/Підключіть Trello/).length).toBeGreaterThan(0);
  });

  it('картка справи: «Продовжити» запускає таймер на решту плану', () => {
    const today = new Date();
    const d = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    localStorage.setItem('routine.v1', JSON.stringify({ version: 1, items: [{ id: 'r', title: 'Читання книги', category: 'personal', startDate: d, recurrence: { type: 'daily' }, time: '23:59', durationMin: 30, remindBefore: null }], overrides: { [`r|${d}`]: { status: 'done', spentSec: 60 } }, deleted: {} }));
    renderApp();
    expect(screen.getByText(/1 з 30 хв · 3% недовиконано/)).toBeTruthy();
    fireEvent.click(screen.getByText('Читання книги'));
    fireEvent.click(screen.getByRole('button', { name: /Продовжити · ще 29 хв/ }));
    expect(timerBars()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('routine.timers.v1')!)[0]).toMatchObject({ key: `r|${d}`, durationMin: 29 });
  });

  it('Тиждень і Прогрес відкриваються без помилок', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('tab', { name: /Тиждень/ }));
    expect(screen.getAllByText('Вільний день').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Прогрес/ }));
    expect(await screen.findByText(/Поки немає даних для графіків|Обрані справи/)).toBeTruthy();
    expect(screen.queryByText('Вкладка не відкрилась')).toBeNull();
  });
});

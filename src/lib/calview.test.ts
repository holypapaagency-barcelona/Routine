import { describe, expect, it } from 'vitest';
import { eventsByDay, stepDate, toCalEvent, visibleRange } from './calview';

describe('calview', () => {
  it('діапазони: день, тиждень (Пн–Нд), місяць із повними тижнями', () => {
    expect(visibleRange('day', '2026-12-19')).toEqual({ from: '2026-12-19', to: '2026-12-19' });
    expect(visibleRange('week', '2026-12-19')).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(visibleRange('month', '2026-12-19')).toEqual({ from: '2026-11-30', to: '2027-01-03' });
  });
  it('крок вигляду, зокрема місяць із 31-го', () => {
    expect(stepDate('day', '2026-12-31', 1)).toBe('2027-01-01');
    expect(stepDate('week', '2026-12-19', -1)).toBe('2026-12-12');
    expect(stepDate('month', '2026-01-31', 1)).toBe('2026-02-01');
    expect(stepDate('month', '2026-01-15', -1)).toBe('2025-12-01');
  });
  it('цілоденна подія: кінець ексклюзивний; скасовані й без старту відкидаються', () => {
    const e = toCalEvent({ id: 'a', summary: 'Відпустка', start: { date: '2026-03-02' }, end: { date: '2026-03-05' } })!;
    expect([e.date, e.endDate, e.allDay]).toEqual(['2026-03-02', '2026-03-04', true]);
    expect(toCalEvent({ id: 'b', status: 'cancelled', start: { date: '2026-03-02' } })).toBeNull();
    expect(toCalEvent({ id: 'c' })).toBeNull();
  });
  it('подія з часом: локальні дата й час; опівнічний кінець лишається у своєму дні; позначки', () => {
    const s = new Date(2026, 2, 2, 9, 0).toISOString();
    const en = new Date(2026, 2, 3, 0, 0).toISOString();
    const e = toCalEvent({ id: 'd', summary: ' Біг ', start: { dateTime: s }, end: { dateTime: en }, extendedProperties: { private: { routine: '1' } } })!;
    expect(e).toMatchObject({ title: 'Біг', date: '2026-03-02', endDate: '2026-03-02', time: '09:00', endTime: '00:00', mine: true, allDay: false });
    expect(toCalEvent({ id: 'e', eventType: 'birthday', start: { date: '2026-03-02' } })).toMatchObject({ birthday: true, title: '(без назви)' });
  });
  it('по днях: багатоденні в кожному дні, цілоденні першими, потім за часом', () => {
    const ev = [
      toCalEvent({ id: '1', summary: 'Б', start: { dateTime: new Date(2026, 2, 3, 15, 0).toISOString() } })!,
      toCalEvent({ id: '2', summary: 'А', start: { dateTime: new Date(2026, 2, 3, 8, 0).toISOString() } })!,
      toCalEvent({ id: '3', summary: 'Подорож', start: { date: '2026-03-02' }, end: { date: '2026-03-05' } })!,
    ];
    const m = eventsByDay(ev, '2026-03-03', '2026-03-03');
    expect(m.get('2026-03-03')!.map((x) => x.title)).toEqual(['Подорож', 'А', 'Б']);
    expect([...eventsByDay(ev, '2026-03-02', '2026-03-08').keys()]).toEqual(['2026-03-02', '2026-03-03', '2026-03-04']);
  });
});

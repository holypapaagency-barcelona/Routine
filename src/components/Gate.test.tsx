// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetToken } from '../lib/drive';
import { mockGoogle, mockHttp } from '../test/http';

// Екран входу ввімкнено, власник — owner@example.com (у збірці зберігається лише SHA-256 пошти).
vi.mock('../lib/gate', async (orig) => ({ ...(await orig<typeof import('../lib/gate')>()), gateEnabled: true, ALLOWED_HASH: 'c8cd3c6427301eaf6665bccacd65ddb614527acc843a15463e3faba57124c351' }));
const { Gate } = await import('./Gate');

const user = (email: string) => mockHttp([['GET', /userinfo/, { email, email_verified: true }]]);
const app = () => render(<Gate><p>ДОДАТОК</p></Gate>);

beforeEach(() => { forgetToken(); localStorage.setItem('routine.sync.v1', JSON.stringify({ clientId: 'cid' })); });

describe('Gate: доступ лише власнику', () => {
  it('власник входить (пошта без урахування регістру); пристрій стає довіреним, синхронізація вмикається', async () => {
    mockGoogle(); user('Owner@Example.com');
    app();
    expect(await screen.findByText('ДОДАТОК')).toBeTruthy();
    expect(Number(localStorage.getItem('routine.gate.ok'))).toBeGreaterThan(0);
    expect(JSON.parse(localStorage.getItem('routine.sync.v1')!)).toMatchObject({ enabled: true, clientId: 'cid' });
  });
  it('чужий акаунт — відмова, токен відкликано, довіру знято', async () => {
    const g = mockGoogle(); user('stranger@example.com');
    localStorage.setItem('routine.gate.ok', '1');
    app();
    expect(await screen.findByText('Цей акаунт Google не має доступу до додатка.')).toBeTruthy();
    expect(g.revoke).toHaveBeenCalled();
    expect(localStorage.getItem('routine.gate.ok')).toBeNull();
    expect(screen.queryByText('ДОДАТОК')).toBeNull();
  });
  it('тиха перевірка не вдалась — кнопка входу; вхід дотиком відкриває додаток', async () => {
    mockGoogle({ fail: 'interaction_required' });
    app();
    const btn = await screen.findByRole('button', { name: 'Увійти через Google' });
    mockGoogle(); user('owner@example.com');
    fireEvent.click(btn);
    expect(await screen.findByText('ДОДАТОК')).toBeTruthy();
  });
  it('довірений пристрій без мережі відкривається одразу (90 днів)', async () => {
    localStorage.setItem('routine.gate.ok', String(Date.now()));
    mockGoogle(); // userinfo недоступний — мережі немає
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    app();
    expect(screen.getByText('ДОДАТОК')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('ДОДАТОК')).toBeTruthy());
  });
});

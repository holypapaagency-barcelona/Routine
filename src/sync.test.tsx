// @vitest-environment happy-dom
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetToken } from './lib/drive';
import { mockGoogle, mockHttp } from './test/http';
import { StoreProvider, useStore } from './store';
import { SyncProvider, useSync } from './sync';
import type { Item } from './types';

const wrapper = ({ children }: { children: ReactNode }) => <StoreProvider><SyncProvider>{children}</SyncProvider></StoreProvider>;
const use = () => renderHook(() => ({ store: useStore(), sync: useSync() }), { wrapper });
const item = (id: string, updatedAt: number): Item => ({ id, title: id, category: 'work', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 10, remindBefore: null, updatedAt });
const FILES = /drive\/v3\/files/;

beforeEach(() => {
  forgetToken();
  localStorage.setItem('routine.sync.v1', JSON.stringify({ enabled: true, clientId: 'cid' }));
  localStorage.setItem('routine.v1', JSON.stringify({ version: 1, items: [item('local', 10)], overrides: {}, deleted: {} }));
});

describe('SyncProvider: Google Drive', () => {
  it('зливає віддалені й локальні справи та вивантажує обʼєднаний файл', async () => {
    mockGoogle();
    const remote = { version: 1, items: [item('remote', 20)], overrides: {}, deleted: {} };
    const seen = mockHttp([
      ['GET', /files\?spaces=appDataFolder/, { files: [{ id: 'f1' }] }],
      ['GET', /files\/f1\?alt=media/, remote],
      ['PATCH', /upload.*f1/, {}],
    ]);
    const { result } = use();
    await waitFor(() => expect(result.current.sync.status).toBe('idle'));
    await waitFor(() => expect(seen.some((s) => s.method === 'PATCH')).toBe(true));
    const ids = result.current.store.data.items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['local', 'remote']));
    const uploaded = seen.find((s) => s.method === 'PATCH')!.body as { items: Item[] };
    expect(uploaded.items.map((i) => i.id)).toEqual(expect.arrayContaining(['local', 'remote']));
    expect(JSON.parse(localStorage.getItem('routine.sync.v1')!).fileId).toBe('f1');
  });

  it('файлу ще немає — створює його', async () => {
    mockGoogle();
    const seen = mockHttp([['GET', FILES, { files: [] }], ['POST', /uploadType=multipart/, { id: 'new' }]]);
    const { result } = use();
    await waitFor(() => expect(result.current.sync.status).toBe('idle'));
    await waitFor(() => expect(seen.some((s) => s.method === 'POST')).toBe(true));
  });

  it('потрібен вхід — стан «needs-auth» з повідомленням, дані не чіпаються', async () => {
    mockGoogle({ fail: 'access_denied' });
    const { result } = use();
    await waitFor(() => expect(result.current.sync.status).toBe('needs-auth'));
    expect(result.current.store.data.items.some((i) => i.id === 'local')).toBe(true);
  });

  it('пошкоджений файл у Drive — помилка без вивантаження (локальні дані не перезаписуються)', async () => {
    mockGoogle();
    const seen = mockHttp([['GET', /files\?spaces/, { files: [{ id: 'f1' }] }], ['GET', /alt=media/, new Response('{broken')]]);
    const { result } = use();
    await waitFor(() => expect(result.current.sync.status).toBe('error'));
    expect(result.current.sync.message).toMatch(/пошкоджено/);
    expect(seen.some((s) => s.method === 'PATCH' || s.method === 'POST')).toBe(false);
  });
});

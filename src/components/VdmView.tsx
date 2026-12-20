import { useEffect, useState } from 'react';
import { FORM_LABEL, orderKey, useVdm, type VdmMessage, type VdmOrder } from '../vdm';
import { Btn, cx } from './ui';

type Sub = 'messages' | 'orders';
const FIELD_LABEL: Record<string, string> = {
  work: 'Робота', message: 'Повідомлення', type: 'Вид роботи', size: 'Розмір', budget: 'Бюджет', deadline: 'Бажана дата', idea: 'Ідея',
  order: 'Номер замовлення', order_date: 'Дата замовлення', items: 'Роботи',
};
const when = (iso: string) => new Date(iso).toLocaleString('uk', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const money = (o: VdmOrder) => `${o.total.toLocaleString('uk', { maximumFractionDigits: 2 })} ${o.currency === 'EUR' ? '€' : o.currency}`;

function MessageCard({ m, fresh }: { m: VdmMessage; fresh: boolean }) {
  const urgent = m.form === 'withdrawal';
  return (
    <div className={cx('rounded-2xl border bg-surface p-3 shadow-sm', urgent ? 'border-rose-300' : 'border-slate-200')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{fresh && <span className="mr-1.5 inline-block size-2 rounded-full bg-indigo-500" aria-label="нове" />}{m.name}</div>
          <a href={`mailto:${m.email}`} className="text-sm text-indigo-600">{m.email}</a>
        </div>
        <div className="shrink-0 text-right text-xs text-slate-500">
          <div className={cx('mb-0.5 font-semibold', urgent ? 'text-rose-600' : 'text-slate-600')}>{FORM_LABEL[m.form] ?? m.form}</div>
          {when(m.at)} · {m.lang.toUpperCase()}
        </div>
      </div>
      <dl className="mt-2 grid gap-1 text-sm">
        {Object.entries(m.fields).map(([k, v]) => (
          <div key={k}><dt className="inline text-slate-500">{FIELD_LABEL[k] ?? k}: </dt><dd className="inline whitespace-pre-wrap">{v}</dd></div>
        ))}
      </dl>
      <a href={`mailto:${m.email}`} className="mt-2 inline-block text-sm font-medium text-indigo-600">Відповісти ↗</a>
    </div>
  );
}

function OrderCard({ o, fresh }: { o: VdmOrder; fresh: boolean }) {
  const pending = o.status === 'on-hold' || o.status === 'pending';
  return (
    <div className="rounded-2xl border border-slate-200 bg-surface p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">{fresh && <span className="mr-1.5 inline-block size-2 rounded-full bg-indigo-500" aria-label="нове" />}№{o.number} · {money(o)}</div>
          <div className="truncate text-sm text-slate-500">{o.name || '—'}{o.country ? ` · ${o.country}` : ''}{o.email && <> · <a href={`mailto:${o.email}`} className="text-indigo-600">{o.email}</a></>}</div>
        </div>
        <div className="shrink-0 text-right text-xs text-slate-500">
          <div className={cx('mb-0.5 font-semibold', pending ? 'text-amber-600' : o.status === 'cancelled' || o.status === 'refunded' || o.status === 'failed' ? 'text-slate-400' : 'text-emerald-600')}>{o.status_name}</div>
          {o.date && when(o.date)}
        </div>
      </div>
      {o.items.length > 0 && <ul className="mt-2 list-inside list-disc text-sm">{o.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
      <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
        <span>{o.payment}</span>
        <a href={o.admin_url} target="_blank" rel="noreferrer" className="text-sm font-medium text-indigo-600">Відкрити в адмінці ↗</a>
      </div>
    </div>
  );
}

/** Work → Val del Mar: замовлення й звернення з сайту. */
export function VdmView() {
  const v = useVdm();
  const [sub, setSub] = useState<Sub>('orders');
  const [siteUrl, setSiteUrl] = useState(v.cfg.siteUrl);
  const [token, setToken] = useState(v.cfg.token);

  // Бейдж гасне, коли вкладку відкрито й дані на екрані; точки «нове» лишаються до наступного оновлення
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const ids = [...v.messages.map((m) => m.id), ...v.orders.map(orderKey)];
    const unseen = ids.filter((id) => v.isUnseen(id));
    if (unseen.length === 0) return;
    setFresh((f) => new Set([...f, ...unseen]));
    v.markViewed();
  }, [v.messages, v.orders]);

  const state = { unset: 'Не налаштовано', loading: 'Підключення…', idle: 'Підключено', denied: 'Доступ відхилено', offline: 'Недоступно', error: 'Помилка' }[v.status];
  const setup = (
    <div className="grid gap-2 sm:grid-cols-2">
      <input value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" aria-label="Адреса сайту" placeholder="https://valdelmar.com" />
      <input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" className="h-11 rounded-xl border border-slate-200 px-3" aria-label="Токен" placeholder="Токен (Val del Mar → Routine в адмінці)" />
      <Btn variant="primary" onClick={() => v.setCfg({ siteUrl: siteUrl.trim(), token: token.trim() })} disabled={!token.trim() || !siteUrl.trim()}>Зберегти</Btn>
    </div>
  );

  const tabs: { id: Sub; label: string; n: number }[] = [{ id: 'orders', label: '🛍️ Замовлення', n: v.orders.length }, { id: 'messages', label: '💌 Звернення', n: v.messages.length }];
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">🎨 Val del Mar</h1>
        {v.cfg.token && <a href={v.cfg.siteUrl} target="_blank" rel="noreferrer" className="text-sm text-indigo-600">Відкрити сайт ↗</a>}
      </div>

      {v.status === 'unset' ? (
        <div className="mb-4 rounded-2xl bg-surface p-3 text-sm shadow-sm">
          <p className="mb-2 text-slate-600">Тут з'являться звернення клієнтів із форм сайту й замовлення. Адресу сайту й токен візьміть в адмінці: Val del Mar → Routine. Вводиться один раз і зберігається лише в цьому браузері.</p>
          {setup}
        </div>
      ) : (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-surface p-3 text-sm shadow-sm">
          <div className="min-w-0">
            <div className="font-medium">Сайт · {state}</div>
            <div className="truncate text-xs text-slate-500">
              {v.status === 'idle' && v.lastOk ? `оновлено ${new Date(v.lastOk).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })} · кожну годину` : v.message ?? ''}
            </div>
          </div>
          <Btn variant="soft" onClick={v.refresh}>↻</Btn>
        </div>
      )}

      {v.cfg.token && (
        <>
          <div role="tablist" className="mb-4 flex gap-1 rounded-xl bg-slate-100 p-1">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={sub === t.id} onClick={() => setSub(t.id)}
                className={cx('flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg text-sm', sub === t.id ? 'bg-surface font-semibold text-indigo-600 shadow-sm' : 'text-slate-500')}>
                {t.label}{t.n > 0 && <span className="rounded-full bg-slate-200 px-2 text-xs font-bold text-slate-600">{t.n}</span>}
              </button>
            ))}
          </div>
          {v.status === 'idle' && sub === 'messages' && v.messages.length === 0 && <p className="mb-4 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">Звернень ще немає.</p>}
          {v.status === 'idle' && sub === 'orders' && v.orders.length === 0 && <p className="mb-4 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">Замовлень ще немає.</p>}
          <div className="flex flex-col gap-2">
            {sub === 'messages' ? v.messages.map((m) => <MessageCard key={m.id} m={m} fresh={fresh.has(m.id)} />) : v.orders.map((o) => <OrderCard key={o.id} o={o} fresh={fresh.has(orderKey(o))} />)}
          </div>
          <details className="mt-4 text-sm" open={v.status === 'denied'}>
            <summary className="cursor-pointer text-slate-500">Адреса й токен</summary>
            <div className="mt-2">{setup}</div>
          </details>
        </>
      )}
    </div>
  );
}

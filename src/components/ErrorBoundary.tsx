import { Component, type ReactNode } from 'react';
import { Btn } from './ui';

/** Збій однієї вкладки не гасить увесь додаток; застарілий модуль після деплою лікується одним перезавантаженням. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) {
    console.error('[Routine VdM] tab crashed', error);
    const stale = /dynamically imported module|Importing a module script failed|Loading chunk/i.test(error.message);
    if (stale && sessionStorage.getItem('routine.reloaded') !== '1') {
      sessionStorage.setItem('routine.reloaded', '1');
      void navigator.serviceWorker?.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.update()))).finally(() => location.reload());
    }
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto mt-10 max-w-sm rounded-2xl bg-surface p-6 text-center shadow-sm">
        <div className="mb-2 text-3xl">⚠️</div>
        <div className="mb-1 font-semibold">Вкладка не відкрилась</div>
        <p className="mb-4 break-words text-sm text-slate-500">{this.state.error.message}</p>
        <Btn variant="primary" onClick={() => { sessionStorage.removeItem('routine.reloaded'); location.reload(); }}>Перезавантажити</Btn>
      </div>
    );
  }
}

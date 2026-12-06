import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { StoreProvider } from './store';
import { SyncProvider } from './sync';
import { CalendarProvider } from './calendar';
import { TrelloProvider } from './trello';
import { Gate } from './components/Gate';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Gate>
      <StoreProvider>
        <SyncProvider>
          <CalendarProvider>
            <TrelloProvider>
              <App />
            </TrelloProvider>
          </CalendarProvider>
        </SyncProvider>
      </StoreProvider>
    </Gate>
  </StrictMode>,
);

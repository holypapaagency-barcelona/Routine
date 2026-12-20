# routine-vdm-push — Web Push для Routine VdM

**Тихий режим:** поза коридором (типово з 23:30 до 08:00; `GET/PUT /window` `{start,end}`) (пояс підписки, `tz` у `/subscribe`) Worker нічого не надсилає (крім ручного `/test`).

Cloudflare Worker: приймає від застосунку розклад нагадувань і таймер, щохвилини (cron `* * * * *`) надсилає Web Push на підписані пристрої (iPhone/Apple Watch, Mac, Android). Адреса: `https://routine-vdm-push.routine-vdm-push.workers.dev`.

## API (усе, крім `/health` і `/config`, потребує `Authorization: Bearer <Google access token власника>`)
| Метод | Шлях | Що робить |
|---|---|---|
| GET | `/health` | `{ok:true}` |
| GET | `/config` | публічний VAPID-ключ |
| POST | `/subscribe` | `{subscription, device?: 'phone'\|'desktop'}` — додати пристрій (`device` потрібен для адресних сповіщень) |
| GET / PUT | `/prefs` | `{on, time}` — налаштування нагадування «оберіть рутини» (спільні для всіх пристроїв) |
| POST | `/unsubscribe` | `{endpoint}` |
| PUT | `/schedule` | `{items:[{id,at,title,body,key,tag,to?:'phone'}]}` — замінити розклад |
| GET / PUT | `/lead` | «Нагадати за» `{lead}` — хв до початку (0–1440), спільне для пристроїв |
| GET / PUT / DELETE | `/timer` | спільні таймери (**кілька одночасно**, у KV `timers`; PUT — додати/оновити за `key`, GET — масив, DELETE `?key=…` — зняти один, без `key` — усі): `{key,title,startedAt,endAt\|null}` (сигнал кожні 5 хв після `endAt`; `null` = секундомір). GET — щоб інший пристрій показав і міг зупинити той самий таймер |
| PUT | `/lab` | **лише для `notifier.py`**, заголовок `Authorization: Bearer <NOTIFIER_SECRET>` (не Google-токен): `{items:[{id,level,title,body}]}` — зберегти список Laboratory й надіслати push про нові критичні |
| GET | `/lab` | список Laboratory, який надіслав notifier (для телефона) |
| POST | `/test` | тестовий push на всі пристрої |

Стан у KV `STATE`: `subs`, `schedule`, `sent`, `timer`, `lab`, `labSeen`. Файли: `src/core.ts` (чиста логіка, тести в `../src/lib/push.test.ts`), `src/index.ts` (HTTP + cron).

## Розгортання / оновлення
```bash
npm install
npx wrangler login
npx wrangler kv namespace create STATE     # id → wrangler.toml (уже вписано)
npm run vapid                              # нова пара ключів (лише якщо міняєте)
npx wrangler secret put VAPID_PUBLIC
npx wrangler secret put VAPID_PRIVATE
npx wrangler secret put NOTIFIER_SECRET        # той самий, що ROUTINE_PUSH_SECRET у ~/.routine-vdm/notifier.env
npx wrangler secret put ALLOWED_EMAIL_SHA256   # npm run lock -- you@gmail.com у корені
npx wrangler deploy
```
Зміна VAPID-ключів знецінює всі підписки: на кожному пристрої треба вимкнути й знову увімкнути push. Секрети (`VAPID_PRIVATE`) не комітяться.

## Діагностика
- `npx wrangler tail` — журнал у реальному часі. Кожна відправка пишеться рядком `push <статус> <хост push-сервісу> <phone|desktop|-> <tag>` (`201` = сервіс прийняв; тіла повідомлень і ключі не логуються).
- Перевірка «додаток закрито»: повністю закрийте застосунок, заблокуйте телефон і надішліть тест; якщо в журналі `201`, а сповіщення не видно, дивіться налаштування iOS (Фокус, «Сповіщення» застосунку) і Apple Watch (сповіщення, прийняті на годиннику, зникають із телефона).
- `403 BadJwtToken` від `web.push.apple.com` → `VAPID_SUBJECT` має бути реальним `https://` URL або справжнім `mailto:` (не `.invalid`).
- Тест «надіслано», але не видно → дивіться `wrangler tail`: помилки push-сервісів пишуться лише в журнал, відповідь `/test` завжди `ok`.
- «Сервер push не впустив» у застосунку → пошта Google не збігається з хешем у `ALLOWED_EMAIL_SHA256`.
- Тест не приходить на iPhone → застосунок має бути відкритий з іконки на головному екрані, сповіщення дозволені, iOS ≥ 16.4.

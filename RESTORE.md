# Відновлення Routine VdM

Остання стабільна версія: тег **`v1.2-stable`** (єдина: старі стабільні теги й копії видаляються після фіксації нової). Резервні копії (на маку, поза репозиторієм): `~/Backups/Routine-VdM/` — `routine-vdm-<тег>.bundle` (повний git-репозиторій з історією й тегами) та `routine-vdm-<тег>.tar.gz` (робочі файли разом із `.env.local`, без `node_modules`/`dist`) + `SHA256SUMS`.

## 1. Повернути код
```bash
# з GitHub:
git clone https://github.com/holypapaagency-barcelona/Routine.git && cd Routine && git checkout v1.2-stable
# або з резерву:
git clone ~/Backups/Routine-VdM/routine-vdm-v1.2-stable.bundle Routine && cd Routine && git checkout v1.2-stable
# або розпакувати архів:
tar -xzf ~/Backups/Routine-VdM/routine-vdm-v1.2-stable.tar.gz
npm install && npm test && npm run build      # 250 тестів мають бути зелені
```
Повернути лише зламану поточну гілку до стабільної: `git checkout main && git reset --hard v1.2-stable && git push --force-with-lease` (перезапише `main`, робіть свідомо). Деплой на GitHub Pages піде автоматично.

## 2. Сайт (GitHub Pages)
Репозиторій → Settings → Pages → Source: GitHub Actions. Змінні Actions (Settings → Variables): `VITE_GOOGLE_CLIENT_ID`, `VITE_ALLOWED_EMAIL_SHA256` (хеш: `npm run lock -- пошта`); `VITE_PUSH_URL` за замовчанням у `deploy.yml`.

## 3. Push Worker (Cloudflare)
Код у `push-worker/`. Якщо Worker зник або акаунт інший:
```bash
cd push-worker && npm install && npx wrangler login
npx wrangler kv namespace create STATE        # новий id → wrangler.toml
npm run vapid
npx wrangler secret put VAPID_PUBLIC
npx wrangler secret put VAPID_PRIVATE
npx wrangler secret put ALLOWED_EMAIL_SHA256
npx wrangler secret put NOTIFIER_SECRET       # той самий, що в ~/.routine-vdm/notifier.env (ROUTINE_PUSH_SECRET)
npx wrangler deploy                           # нова адреса → VITE_PUSH_URL (змінна Actions або deploy.yml)
```
`VAPID_PRIVATE` не зберігається нікуди, крім Cloudflare: при втраті створюється нова пара. Тоді на **кожному пристрої** треба «Вимкнути» й знову «Увімкнути» push. Розклад і підписки в KV відновлюються самі (застосунок публікує розклад).

## 4. Дані користувача
Справи лежать у браузері кожного пристрою й у прихованій папці Google Drive (`routine-data.json`) — вони не залежать від коду; після повернення коду просто увійдіть у Google, і синхронізація їх підтягне. Додатково: «Ще → Дані → Експорт JSON».
Trello ключ/токен зберігаються лише в браузері пристрою: нові — https://trello.com/power-ups/admin (інструкція в README).

## 5. Laboratory VdM (локально)
`~/VSCode/Laboratory VdM/launch_app.sh` і `~/Applications/Laboratory VdM.app` (створення: `Laboratory VdM/DEV.md`; сервіс запускається як `python -m streamlit`, бо у шляху є пробіл). Автозапуск серверів: `com.kupazhlab.server` і `com.kupazhlab.notifier` у launchd. Push із notifier на телефон: `~/.routine-vdm/notifier.env` (`ROUTINE_PUSH_URL`, `ROUTINE_PUSH_SECRET`, chmod 600, поза репозиторіями); перезапуск — `launchctl kickstart -k gui/$(id -u)/com.kupazhlab.notifier`.

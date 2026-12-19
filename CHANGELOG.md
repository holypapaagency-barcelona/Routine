# Історія змін

## Не випущено
- Вкладки «День» і «Тиждень» об'єднано у вкладку **Routine** з підвкладками (7 вкладок → 6; клавіші 1–6).
- Перемикач теми «Світла / Темна» у вкладці «Ще» (окремо на кожному пристрої).
- Push Worker: `VAPID_SUBJECT` змінено з `mailto:…@routine.invalid` на `https://` URL застосунку — Apple відхиляла такий підпис (`403 BadJwtToken`), тож на iPhone/Apple Watch push не приходили.

## 1.1 — стабільна (2026-12-07), тег `v1.1-stable`; відновлення — [RESTORE.md](RESTORE.md)
- Вкладка й вікно «Laboratory» → **Laboratory VdM**; усі тексти «Routine» → «Routine VdM».
- Локальні папки: `Routine` → `Routine VdM`, `Laboratory` → `Laboratory VdM` (launchd, venv і ярлик оновлено).
- `Laboratory VdM/launch_app.sh` + `~/Applications/Laboratory VdM.app`: KupazhLab як окреме вікно Chrome.
- Журнал помилок відправки push у Worker.

## 1.0 — стабільна (2026-12-07), тег `v1.0-stable`
- Назва застосунку: **Routine VdM**.
- Нагадування за 5 хв → вікно «Почати / Завершити» → таймер зворотного відліку, сигнал кожні 5 хв, облік часу (`spentSec`) і графіки «Час із таймера».
- Push-сповіщення при закритому додатку через Cloudflare Worker (iPhone, Apple Watch, Mac); календар без нагадувань.
- Автосинхронізація Drive/Календар/Trello кожні 5 хв; Laboratory — 30 хв, Val del Mar — 1 год.
- Автоматичний вхід: збереження токена Google, довірений пристрій 90 днів.
- Вкладки: прибрано «Місяць»; Work лише з Trello; «Заміси» й «Замовлення» активні за замовчанням.
- Підсвічування прострочених і пропущених справ; ErrorBoundary на вкладках.
- Laboratory на телефоні через Drive (`routine-lab.json`).
- Чистка коду: прибрано невикористане, дубль завантаження в Drive, службовий файл.

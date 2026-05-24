# Notification Preferences Service

Единый источник правды о том, какие уведомления и по каким каналам можно
отправлять конкретному пользователю. Сервис учитывает дефолтные настройки,
индивидуальные предпочтения пользователя, глобальные политики (например,
региональные запреты) и quiet hours в таймзоне пользователя.

Стек: **TypeScript**, **Node.js 20+**, **Fastify**, **Drizzle ORM**, **PostgreSQL 16**, **Vitest**.

---

## Быстрый старт

```bash
# 1. Поднять Postgres
docker compose up -d postgres

# 2. Установить зависимости
npm install

# 3. Скопировать переменные окружения
cp .env.example .env

# 4. Применить миграции и засеять дефолты
npm run db:migrate
npm run db:seed

# 5. Запустить сервис в dev-режиме
npm run dev
# → http://localhost:3000
```

Проверка работоспособности:

```bash
curl http://localhost:3000/healthz
curl http://localhost:3000/users/alice/preferences | jq .
```

## Тесты

```bash
# Postgres должен быть запущен (docker compose up -d postgres).
# Тесты создают временную базу nps_test_<pid>, прогоняют миграции и удаляют её.
npm test
```

Раскладка:
- `tests/*.unit.test.ts` — pure-логика (evaluator, quiet hours), без БД.
- `tests/*.integration.test.ts` — сервис и HTTP-эндпоинты против реального Postgres.

Чтобы прицелить тесты на свою БД, выставите `TEST_DATABASE_URL` (тогда не будет
авто-создания/удаления базы) и опционально `TEST_ADMIN_DATABASE_URL` для
подключения к `postgres`-БД при автосоздании.

## API

| Метод | Путь                        | Назначение                                          |
|-------|-----------------------------|-----------------------------------------------------|
| GET   | `/healthz`                  | Liveness                                            |
| GET   | `/users/:id/preferences`    | Эффективные предпочтения пользователя (с источником)|
| POST  | `/users/:id/preferences`    | Изменение предпочтений / quiet hours (идемпотентно) |
| POST  | `/evaluate`                 | Решение allow/deny для конкретной отправки          |
| GET   | `/policies`                 | Список глобальных политик                           |
| POST  | `/policies`                 | Создание глобальной политики                        |

### GET `/users/:id/preferences`

```json
{
  "userId": "alice",
  "preferences": [
    { "notificationType": "transactional", "channel": "email", "enabled": true,  "source": "default" },
    { "notificationType": "marketing",     "channel": "email", "enabled": false, "source": "default" }
  ],
  "quietHours": null
}
```

Возвращается **полная матрица** (тип × канал) с пометкой `source`: `default` или
`user`. Это удобно для UI и предсказуемо для интеграторов.

### POST `/users/:id/preferences`

```json
{
  "preferences": [
    { "notificationType": "marketing", "channel": "email", "enabled": false }
  ],
  "quietHours": {
    "startTime": "22:00",
    "endTime":   "08:00",
    "timezone":  "Europe/Moscow"
  }
}
```

- Любое из полей `preferences` / `quietHours` опционально.
- `quietHours: null` явно очищает окно.
- Ответ:

```json
{ "applied": 1, "unchanged": 0, "quietHours": "set" }
```

Повторный идентичный запрос вернёт `applied: 0, unchanged: 1, quietHours:
"unchanged"` и не тронет ни одной строки в БД.

### POST `/evaluate`

```json
{
  "userId": "user-1",
  "notificationType": "marketing",
  "channel": "sms",
  "region": "EU",
  "datetime": "2026-05-21T21:30:00Z"
}
```

Ответ:

```json
{
  "decision": "deny",
  "reason": "blocked_by_global_policy",
  "details": { "matchedPolicyId": "…" }
}
```

Возможные `reason`: `allowed`, `blocked_by_global_policy`, `user_disabled`,
`default_disabled`, `quiet_hours`.

### POST `/policies`

```json
{
  "notificationType": "marketing",
  "channel": "sms",
  "region": "EU",
  "action": "deny",
  "description": "GDPR — no marketing SMS in EU"
}
```

Любое из полей `notificationType` / `channel` / `region` может быть `null` —
это wildcard «любое». В реальном продакшене этот эндпоинт стоял бы за
internal-only ingress или RBAC; здесь оставлен открытым для удобства.

---

## Архитектура

```
src/
├── domain/                      ← чистая бизнес-логика, без IO
│   ├── types.ts                 ← NotificationType / Channel / Region / Decision …
│   ├── quietHours.ts            ← timezone-aware окно, bypass-список
│   └── evaluator.ts             ← пайплайн решения allow/deny
├── application/
│   └── preferencesService.ts    ← оркестратор: тянет данные, вызывает evaluator, пишет логи
├── infrastructure/
│   ├── db/                      ← Drizzle-схема, клиент, миграции, seed
│   ├── repositories/            ← узкие интерфейсы к таблицам
│   └── logger.ts                ← pino
├── api/
│   ├── schemas.ts               ← zod-схемы запросов
│   ├── routes/                  ← Fastify-маршруты
│   └── server.ts                ← сборка Fastify
├── composition.ts               ← DI: собирает контейнер
├── config.ts                    ← разбор env через zod
└── index.ts                     ← entrypoint
```

### Ключевые решения

- **Разделение типа и канала.** В ТЗ примеры вроде `marketing_email` — это
  одновременно семантика и канал. Я разнёс их: `NotificationType` (что это
  такое: `transactional` / `marketing` / `security` / `product_updates`) и
  `Channel` (как доставлять: `email` / `sms` / `push` / `messenger`).
  Предпочтения хранятся как (user, type, channel). Это позволяет, например,
  отключить «маркетинг во все каналы кроме email» одним батчем.

- **Чистый evaluator.** Доменная функция `evaluate(input, context)` ничего не
  знает про БД. Application-слой готовит контекст (defaults, override, quiet
  hours, matching policies) и зовёт её. Это даёт быстрые unit-тесты на десятки
  кейсов без поднятия Postgres.

- **Порядок решений.** Реализован как явная иерархия:
  1. **Global deny policy** — всегда побеждает, в том числе явный user-opt-in.
     Это нужно для compliance (GDPR-запрет на маркетинг в EU нельзя обойти
     согласием пользователя).
  2. **User explicit OFF** — пользователь сильнее дефолта.
  3. **Quiet hours** — только если базовая отправка вообще разрешена и тип
     не в bypass-списке (transactional / security доходят всегда, иначе мы
     рискуем SLA — не доставленный код подтверждения хуже доставленного
     ночью).
  4. **User explicit ON** или **дефолт ON** → allow.
  5. **Дефолт OFF / отсутствует** → deny `default_disabled` (fail-closed).

- **Идемпотентность.** Реализована на уровне SQL через CTE с предварительным
  чтением: `INSERT … ON CONFLICT DO UPDATE` под капотом, но `changed: true`
  возвращается только если строка действительно изменилась. Это даёт
  предсказуемый ответ API и не шумит в логах/метриках при повторных запросах
  (важно для at-least-once доставки команд из шины событий).

- **Quiet hours и таймзоны.** Храним время как `TIME` без зоны и отдельно
  IANA-таймзону. Сравнение выполняется через **luxon** — корректно работает
  с DST и wrap-around (22:00 → 08:00). Edge: `start` включительно, `end`
  исключительно; нулевое окно трактуется как «выключено», а не «всегда».

- **Глобальные политики с wildcard.** Каждое из `notification_type`,
  `channel`, `region` может быть `NULL` (любое). Это позволяет описывать
  «запретить весь маркетинг в EU» одной строкой, а не перечислением.

- **Observability.** Через `pino` логируются:
  - `preference.changed` / `preference.noop` / `quiet_hours.set` /
    `quiet_hours.cleared` — изменения настроек;
  - `evaluation.decision` — каждое решение со всеми его измерениями
    (тип/канал/регион/decision/reason).

  Структурированные поля позволяют сразу класть всё в Loki/ELK и строить
  дашборды. Места для метрик размечены комментариями в
  `application/preferencesService.ts` — там же логичнее всего инкрементировать
  counter по `decision`+`reason` и таймер на полный путь.

---

## Что бы добавил перед продом

- **Аутентификация и авторизация.** Сейчас все эндпоинты открыты. Минимум —
  JWT/mTLS на write-эндпоинты, отдельный admin-токен для `/policies`.
- **Кэш.** `evaluate` — самый горячий путь. Дефолты и политики меняются
  редко — отличный кандидат на in-process LRU/Redis с инвалидацией по
  pub/sub. Per-user override → короткий TTL (или write-through).
- **Метрики и трейсы.** Prometheus-counter
  `notification_decisions_total{decision,reason,channel,type,region}`,
  гистограмма `notification_evaluate_duration_seconds`, OpenTelemetry-traces
  через `@fastify/otel`.
- **Аудит изменений.** Отдельная append-only таблица `preference_audit_log`
  (кто/когда/что/предыдущее значение). Сейчас это видно только в логах.
- **Версионирование политик.** SCD-2 или event-sourcing на `global_policies`
  — чтобы можно было реплеить старые решения и доказывать compliance
  «во столько-то такая-то отправка была заблокирована из-за такой-то
  политики».
- **GraphQL-фасад поверх REST**, если клиенты захотят выбирать поля.
- **Batch-evaluate** — большинство кампаний шлют сразу пачке пользователей;
  массовый `POST /evaluate-bulk` существенно дешевле, чем N HTTP-вызовов.
- **Per-channel rate limits и frequency caps** (например, не больше 1
  маркетингового email/день) — естественное расширение текущей модели.
- **Контрактные тесты** на схемы API (Pact / openapi-typescript).
- **Загрузка дефолтов из конфига** (а не только seed-скриптом), чтобы их
  можно было ревьюить как код.
- **CI**: lint + typecheck + test matrix против нескольких версий Postgres.
- **Outbox** для исходящих событий «preference.changed» (если другие сервисы
  должны реагировать).

---

## Структура БД

- `default_preferences (notification_type, channel) → enabled` —
  системная матрица дефолтов.
- `user_preferences (user_id, notification_type, channel) → enabled` —
  override-ы пользователя (PK — естественный, что и даёт идемпотентность).
- `user_quiet_hours (user_id) → start_time, end_time, timezone` — одно окно
  на пользователя.
- `global_policies (id, notification_type?, channel?, region?, action,
  description)` — политики с wildcard-полями.

Миграции лежат в `src/infrastructure/db/migrations/`. Поскольку
`drizzle-kit generate` требует подключения к БД, начальный SQL положен в
репозиторий вручную; `npm run db:generate` будет использоваться для будущих
изменений схемы.

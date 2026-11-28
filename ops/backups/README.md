# payout-backups

Приватный репозиторий с резервными копиями базы Payout и пингом от паузы.

| Workflow | Когда | Что делает |
|---|---|---|
| `backup.yml` | каждый понедельник | выгружает схему, данные (`public`, `auth`) и роли в `dumps/`, коммитит |
| `keepalive.yml` | раз в два дня | читает строку из таблицы `heartbeat`, чтобы Supabase не ставил проект на паузу |

## Настройка (один раз)

Переменные и секреты лучше задать на уровне **организации** GitHub — тогда их видят оба репозитория.

| Имя | Тип | Значение |
|---|---|---|
| `SUPABASE_URL` | variable | адрес проекта, `https://xxxx.supabase.co` |
| `SUPABASE_ANON_KEY` | variable | публичный (anon / publishable) ключ |
| `SUPABASE_DB_URL` | **secret** | строка подключения к базе (Project Settings → Database → Connection string, режим Session pooler) |

## Восстановление

1. Создать новый проект Supabase.
2. В нём применить роли, схему и данные по порядку:
   ```
   psql "<строка подключения нового проекта>" -f dumps/roles.sql
   psql "<строка подключения нового проекта>" -f dumps/schema.sql
   psql "<строка подключения нового проекта>" -c "SET session_replication_role = replica" -f dumps/data.sql
   ```
3. Поменять `SUPABASE_URL` / `SUPABASE_ANON_KEY` в переменных организации и перезапустить сборку сайта.
4. В Supabase нового проекта снова включить вход через Discord (см. SETUP.md в основном репозитории).

Прошлые копии — в истории коммитов (`git log -- dumps/`).

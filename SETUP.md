# Настройка облака (Supabase + Discord)

Один раз, ~30 минут. Всё бесплатно. Все аккаунты заводятся так, чтобы у них было **минимум два владельца** — см. [HANDOVER.md](HANDOVER.md).

## 1. Supabase

1. Зайдите на [supabase.com](https://supabase.com) (удобно через GitHub).
2. Создайте **организацию** (Free) → в Team пригласите второго владельца (Owner).
3. **New project**: имя `payout`, регион ближе к игрокам (например, Frankfurt). Пароль базы сохраните в менеджер паролей — он нужен для копий.
4. Когда проект создан, откройте **Project Settings → API** и запишите:
   - **Project URL** — `https://xxxx.supabase.co`
   - **anon / publishable key** — публичный ключ (его можно класть в код сайта).
   - `service_role` / secret ключ **никому не передавайте и никуда не вставляйте** — он не нужен.

## 2. Discord (вход без бота)

1. [discord.com/developers](https://discord.com/developers/applications) → **Teams → New Team** (`Payout`) → пригласите второго владельца.
2. **New Application** → владелец — команда `Payout`, имя `Payout`.
3. **OAuth2** → скопируйте **Client ID**, нажмите **Reset Secret** и скопируйте **Client Secret**.
4. **OAuth2 → Redirects** → добавьте адрес из шага 3.3 ниже (`https://xxxx.supabase.co/auth/v1/callback`).

## 3. Вход через Discord в Supabase

1. Supabase → **Authentication → Sign In / Providers → Discord** → включить, вставить Client ID и Client Secret.
2. **Authentication → URL Configuration**:
   - Site URL: `https://payout-gta5rp.github.io/`
   - Redirect URLs: `https://payout-gta5rp.github.io/**` и `http://localhost:5173/**`
3. Там же, в настройках Discord-провайдера, скопируйте **Callback URL** и вставьте его в Discord (шаг 2.4).

## 4. Схема базы

В терминале в папке проекта:

```powershell
npx supabase@3.4.0 login
```

```powershell
npx supabase@3.4.0 link --project-ref xxxx
```

(`xxxx` — из адреса проекта; спросит пароль базы — введите сами)

```powershell
npx supabase@3.4.0 db push --remote
```

(`--remote` обязателен: без него CLI третьей версии пытается залить миграции в локальную базу в Docker. Если спросит пароль базы — введите сами.)

Миграции лежат в `supabase/migrations/`, их проверяют тесты `supabase/tests/` (запускаются вместе с `npm test`).

## 5. Первый суперадмин

1. Откройте сайт, войдите через Discord (вы увидите «нет организации» — это нормально).
2. Supabase → **SQL Editor** → выполните, подставив свой ник Discord:
   ```sql
   insert into platform_roles (user_id, role)
   select id, 'superadmin' from profiles where username = 'ВАШ_НИК';
   ```
3. Обновите страницу — появится «Админ-панель». Дальше админов и суперадминов назначаете уже в ней (сделайте хотя бы двух суперадминов).

## 6. GitHub: адрес базы для сайта и копий

Организация `payout-gta5rp` → **Settings → Secrets and variables → Actions**:

| Где | Имя | Значение |
|---|---|---|
| Variables | `SUPABASE_URL` | Project URL |
| Variables | `SUPABASE_ANON_KEY` | anon / publishable key |
| Secrets | `SUPABASE_DB_URL` | кнопка **Connect** → **Session pooler** (не Direct!), `[YOUR-PASSWORD]` заменить на пароль базы |

`SUPABASE_DB_URL` должен выглядеть как `postgresql://postgres.<id проекта>:<пароль>@aws-….pooler.supabase.com:5432/postgres`.
Строка **Direct connection** (`db.<id>.supabase.co`) не подойдёт: она только по IPv6, а у серверов GitHub IPv6 нет.
Если в пароле есть `@ : / # ?` — закодируйте их (`@` → `%40`, `#` → `%23`) или смените пароль на буквенно-цифровой.
После сохранения GitHub не показывает значение секрета — пустое поле при редактировании это нормально.

Потом: репозиторий сайта → **Actions → «Сборка и публикация» → Run workflow**. После этого сайт работает в облачном режиме.
Репозиторий `payout-backups` → **Actions** → запустите вручную «Резервная копия базы» и «Пинг базы», чтобы убедиться, что всё работает.

## 7. Запасной пинг (необязательно, 2 минуты)

[cron-job.org](https://cron-job.org) → новый задание:
- URL: `https://xxxx.supabase.co/rest/v1/heartbeat?select=note&limit=1`
- Расписание: раз в 2 дня
- Заголовок: `apikey: <anon key>`

## Локальная разработка с облаком

Создайте файл `.env.local` (в git не попадает):

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
```

Без него `npm run dev` работает в локальном режиме с демо-данными.

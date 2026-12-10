# План: автономные доски и надёжность пайплайнов

Статус: черновик для согласования. Код не начат.

Документ описывает только платформенные механизмы. «v3», «волны» и бизнес-термины клиента
(узлы, волна, N3/N5) здесь не используются: это внешние ярлыки, а не сущности Harnesys.
Порядок работ ниже — наши этапы A–D, а не релизный план клиента.

## 1. Что уже есть и не перестраивается

- **Правила доски** — события `issue_created`, `status_entered`, `run_settled`; условия по
  карточке; действия `assign`, `set_status`, `notify`, `add_label`, `remove_label`, `unassign`,
  `stop`, `wake_agent`, `redispatch`. `set_status` каскадируется в том же проходе, лимит 5
  переходов, повторный вход в тот же статус в одном каскаде блокируется. `ruleTrace` уже
  отдаёт matched/skipped.
- **Политики эскалации** — отдельный планировщик (30 с), шаги `afterMinutes`, действия
  `notify` / `assign` / `set_status`. `assign` в started-колонке уже запускает агента через
  `dispatchIfStarted`; `notify` не запускает.
- **Исполнения** — `issue_executions` хранит `requested_status`, `run_id`, агента и состояние;
  `runs` хранит `on_node_id`, `status`, `stop_reason`.
- **Права shell** — durable-правила `shell-cmd` (allow/deny) на агента и на всю организацию,
  с проверкой operator-сегментов и вложенных payload.
- **Стоимость** — read-model `usage` уже умеет разрезы по карточке и прогону; `usage.run_id`
  соединяется с `issue_executions` и `runs`.

Вывод: новых сущностей «правило», «планировщик», «очередь», «узел» и «волна» не добавляем.
Расширяем словарь существующих механизмов.

## 2. Запросы клиентов → механизм → изменение

| Запрос | Куда ложится | Что меняем |
|---|---|---|
| Исход прогона как условие правила, с `assign` | триггер `run_settled` | `outcomes` в триггере, `stopReason` в payload, разрешить `assign` |
| «Карточка висит в колонке N минут» | политики эскалации | `issue.status_aged` + набор `statuses` в политике |
| Счётчик попыток и защита от петель | правила доски + исполнения | `attempts { scope, op, value }`, safety cap |
| Гранулярный deny процесса | правила `shell-cmd` | контракт matcher’а, `shell_check`, org-scope в UI |
| Стоимость по карточке/прогону/статусу/узлу | read-model `usage` | `groupBy: issue|run`, `statusKey`, `nodeId`, `outcome` |
| Экспорт цепочки карточки | read-model + tool | `issue_export` по доске и окну дат |
| Идемпотентность утреннего cron | `issue_create` | `clientKey` на доске |
| SLA на blocked | политики эскалации | частный случай `issue.status_aged`, без отдельной механики |
| «Почему карточка стоит и что дальше» | `issue_get` + reason codes | закрытый словарь причин + блок `next` |
| Предпросмотр правила на карточке | `board_rule_save` | `preview: true` без сохранения |
| Третья проекция доски | UI доски | вкладка «Диаграмма» над статусами и правилами |

## 3. Семантика

### 3.1. `run_settled`

- `outcomes` — обязательное непустое поле: `completed | failed | budget-exhausted | cancelled`.
  Отдельного `stopped` не вводим: Stop уже приходит терминальным исходом `cancelled`,
  а `stopReason` — деталь журнала исполнений. `cancelled` — обычный исход;
  правило, которое не хочет «воскрешать» отмену, просто его не перечисляет.
- `stopReason` попадает в payload `issue-execution-settled` и в журнал исполнений с первого
  дня, даже если правила его пока не матчат. Позже «прервали прогон» и «отменили карточку»
  можно будет различить без смены контракта исхода.
- Совместимость: миграция проставляет существующим `run_settled`-правилам
  `outcomes: [completed, failed, budget-exhausted]`, поэтому отмена не начнёт
  матчиться задним числом. Новые правила обязаны указать outcome явно.
- Исход — свойство события, а не карточки, поэтому он живёт в триггере, как `statusKey`
  у `status_entered`, а не в `conditions`.
- `assign` на `run_settled` разрешён. После сохранения результата правила, если карточка
  оказалась в started-колонке и назначен **другой** агент, вызывается `dispatchIfStarted` —
  лид стартует сразу. Назначение того же актора — no-op по определению ownership, а не
  скрытый авторетрай. Для явного повтора того же исполнителя есть отдельное действие
  `redispatch`: оно стартует прогон для текущего или указанного агента с учётом
  `attempts` и cap и пишется в `fireTrail`.
  В не-started колонке `assign` меняет только владельца, прогон не стартует.
- Исход прогона сохраняется в `issue_executions` до вычисления правил; `issue.statusKey`
  на момент правила — текущий статус карточки.

### 3.2. Попытки и измерения

- Условие `attempts`: `{ scope: 'status' | 'assignee' | 'rule', op: 'gte' | 'eq' | 'lt', value }`.
  Один оператор и одно измерение не зашиваем: следующие счётчики не должны требовать новых
  имён в контракте.
- `status` — терминальные прогоны, у которых `issue_executions.requested_status = issue.statusKey`.
  Не считаются активные (in-flight) прогоны и входящий прогон, которого ещё нет. Считаются
  все терминальные исходы, включая `cancelled`: иначе цикл отмен не дойдёт до cap.
- `assignee` — те же прогоны в текущем статусе, но только для текущего assignee
  («сколько раз этот узел отдавали этому исполнителю»).
- `rule` — количество терминальных прогонов с `issue_executions.rule_id = текущее правило`.
  Источник — тот же журнал исполнений, что у `status`/`assignee`, а не `fireTrail`: журнал
  диспетчеризации может обрезаться/чиститься, и счётчик молча обнулится именно на долгих
  карточках с петлями. Прогон без `run_id` (только резерв) попыткой не считается.
- Пример: первое вхождение в N5 — 0; второе — 1. Правило «второй возврат → blocked» ставит
  `attempts: { scope: 'status', op: 'gte', value: 1 }` на `status_entered` N5 и по `position`
  идёт раньше обычного правила этого статуса.
- `issue_get` отдаёт `attemptsByStatus`, `attemptsByAssignee` и `lastRun`
  (последняя запись исполнения с исходом и `stopReason`).

### 3.3. Safety cap на прогоны в статусе

- Board-default `maxRunsPerStatus` (целое положительное, по умолчанию 10) и
  status-override `maxRunsPerStatus` (nullable, null = board-default). Жёсткого потолка 100
  нет: это наша оценка, а не свойство механики. Правило может опустить порог через
  `attempts`, но не поднять выше эффективного cap.
- Считает те же терминальные прогоны, что и `attemptsByStatus`, включая `cancelled`;
  активный прогон не считается.
- При превышении автоматический запуск (правило или reconciler) не стартует:
  статус не меняется, `blockedReason` = `run cap reached: <n> runs in <status>`,
  в `fireTrail` добавляется запись `suppressed` с этим текстом.
- Явное действие человека или агента снимает cap один раз: `issue_redispatch`, `issue_assign`
  с явным актором, действие `redispatch` из правила или перевод в другой статус. Действие
  пишется в журнал. Автоматический `assign` из правила cap не обходит.
- `issue_get` и `issue_board_list` показывают эффективный лимит и текущее число попыток;
  иначе лид видит «висит» без причины.

### 3.4. Reconciler и occupancy

Проверка «уже сделано» перестаёт опираться на `fireTrail` (журнал диспетчеризации) и correlation.
Для текущего статуса:

1. есть активное исполнение — `running`;
2. guard блокирует — `blocked`;
3. последнее исполнение относится к текущему occupancy (`requestedStatus = statusKey` и
   `settled_at >= status_entered_at`) — occupancy `settled`: прогон закрыт, активного нет.
   После `failed`/`budget-exhausted` решение принимает правило или человек, авторетрая нет;
   код причины (`done` или `completed-awaiting-transition`) вычисляется отдельно по статусу;
4. исполнения в текущем occupancy нет (guard заблокировал до первого прогона) — после снятия
   guard’а `dispatch`;
5. правило сменило assignee — новый desired-агент, dispatch по общим правилам, с учётом cap;
6. для старых карточек с `status_entered_at = NULL` до первого перехода сохраняется текущая
   correlation-логика; после первого перехода occupancy становится точным.

Это закрывает реальную дыру: после снятия blocker’а карточка, которая ещё не запускалась
в этом occupancy, должна стартовать сама; завершённая или упавшая — не должна крутиться.

### 3.5. `issue.status_aged`

- Новый event политики эскалации. Политика принимает набор `statuses: string[]` (1..N)
  и один SLA на политику: у клиента с двенадцатью статусами не должно быть двенадцати
  политик. Один статус в наборе — частный случай.
- В одном scope (board/unit/org) наборы статусов не пересекаются: пересечение — ошибка
  конфигурации, а не выбор «первой подходящей» политики.
- Anchor — `issues.status_entered_at`, а не `updated_at`: комментарий или правка не сбрасывают SLA.
  `NULL` значит «не стареет до первого перехода»: backfill из `updated_at` не делаем, иначе
  в день включения политики получим шторм ложных эскалаций.
- Субъект — открытая карточка в любом статусе набора; архивные и закрытые не попадают.
- Действия существующие: `notify`, `assign` (в started запускает), `set_status`.
- **Дверь для автора воркфлоу.** Политики остаются единственным домом времени: второй
  планировщик и trigger `status_aged` в правилах доски не добавляем — это потребовало бы
  нового sweep’а и нового claim/anchor-хранилища. Вместо этого добавляем board-scope политике
  (`escalation_policies.board_id`) и tool `board_watchdog_set` в issues-пак: автор доски
  создаёт/правит политику `issue.status_aged` со своим набором статусов без org-admin.
  Приоритет выбора: board → unit → org, без стекирования.
- `issue_get` отдаёт `inStatusSince`, применимую политику и следующий шаг;
  `issue_escalate` preview видит `status_aged`. Глобальный `escalation_policy_get` воркерам
  не открываем: это org-config поверхность.
- Дефолтной политики нет: наборы статусов у каждого свои. «blocked > 4 ч → владелец» —
  обычная политика `issue.status_aged` с `statuses: ['blocked']`, `afterMinutes: 240`,
  `notify` или `assign` на владельца.

### 3.6. `clientKey` на `issue_create`

- Необязательный `clientKey` (1..128), уникальный в рамках доски.
- Повтор ключа возвращает существующую карточку с `created: false` и тем же `clientKey`;
  правила, dispatch, комментарии и события не запускаются.
- Батч: `{ created, duplicates, issues, failed }`; дубль не считается созданным.
  Два одинаковых ключа в одном батче — первый создаёт, второй помечается duplicate.
- `issue_get` показывает `clientKey`. Это защита от повторной доставки cron’а, а не замена
  атомарности: одновременный двойной запуск всё равно должен опираться на уникальный индекс.

### 3.7. Shell deny

- Используем правила `shell-cmd`; новых сущностей нет.
- Контракт matcher’а:
  - команда режется по `;`, `&&`, `||`, `|`, переводу строки с учётом кавычек;
  - извлекаются `$()`, backticks, payload после `sh -c`, `bash -c`, `bash -lc`, `bash -ic`,
    `eval`, `xargs`;
  - deny-паттерн матчится не только к полному сегменту, но и к **каждому argv-суффиксу**
    сегмента: `sudo node script.js --publish`, `env FOO=1 node script.js --publish` и
    `command node ...` ловятся без зашитого списка wrapper’ов;
  - список wrapper’ов не является источником истины; незнакомая обёртка не даёт обойти
    суффикс-матч, а динамическая команда (taint) без deny уходит в `ask`, не в `allow`;
  - deny проверяется до allow и до taint; taint не отменяет уже найденный deny.
- `shell_check` — только нормализация и вердикт, без spawn. Возвращает разобранные сегменты,
  `allow|deny|ask`, сработавший паттерн/суффикс и причину.
- В UI снимаем ограничение «shell-правило только на агента»: org-scope уже поддержан бэкендом.
- Тесты: `bash -lc`, `env`, `xargs`, `sudo`, операторы, кавычки, порядок аргументов,
  `--publish=true`, динамические команды.

### 3.8. Стоимость и экспорт

- `usage_report` получает `groupBy: issue|run`; строки прогона получают `statusKey`
  (из `issue_executions.requested_status`), `nodeId` (из `runs.on_node_id`), `outcome`
  и `stopReason` (из журнала исполнений).
- «Волна» в ядро не добавляется: экспорт и стоимость группируются по доске, окну дат,
  явному списку карточек или метке.
- `issue_export`: один вызов с `boardId + from/to + statusKey?`, возвращает карточки
  с `fireTrail`, комментариями, вложениями, прогонами и стоимостью. Пагинация обязательна.
- `budgetUsdDaily` остаётся owner-only настройкой; агенты видят расход через `manager_pulse`.

### 3.9. Почему карточка стоит: один словарь

- Закрытый `IssueInactiveReason` вместо археологии из четырёх источников:
  `running`, `done`, `completed-awaiting-transition`, `failed-no-rule`, `blocked-by-guard`,
  `waiting-blockers`, `cap-reached`, `no-rule-matched`, `same-assignee`, `assignee-is-human`,
  `status-not-started`.
- `done` — только терминальный статус (finished/cancelled) или архив. Для нетерминального
  статуса завершённый прогон — `completed-awaiting-transition`: «прогон закончился, карточка
  не сдвинулась». Это ровно тот инцидент, который раньше выглядел зелёным; по этому коду
  срабатывает watchdog этапа B, а Diagram рисует предупреждение, не `done`.
- Приоритет фиксирован одним owner’ом и покрыт тестами:
  `done` → `running` → `status-not-started` → `cap-reached` → `waiting-blockers` →
  `blocked-by-guard` → `assignee-is-human` → `completed-awaiting-transition` →
  `failed-no-rule` → `no-rule-matched` → `same-assignee`.
  Отдельный тест: открытый блокер + неподходящая метка обязаны дать `waiting-blockers`,
  а не `blocked-by-guard`: оба истинны, но actionable только первый.
- Одно поле на карточке (`issue_get.reason: { code, detail? }`) и те же коды в `fireTrail`,
  `ruleTrace`, `ruleTrace`-превью и UI; `blockedReason` остаётся человекочитаемой деталью,
  не вторым кодом.
- `failed-no-rule` — прогон завершился failed/budget, но ни одно `run_settled`-правило
  не совпало; это отдельный сигнал от «правило не назначило исполнителя».
- Коды не зависят от бизнес-терминов клиента и одинаково работают на любой доске.

### 3.10. `next` и предпросмотр правила

- `issue_get.next` — проекция текущего состояния, не обещание:
  - `onSettle` — какие `run_settled`-правила совпадут и кого назначат;
  - `onStatusEntry` — что сработает при входе в следующий статус (для выбранного `statusKey`);
  - `watchdog` — применимая `status_aged`-политика, следующий шаг и время;
  - `cap` — эффективный лимит и текущее число попыток;
  - `reason` — код из §3.9 и детали.
- `board_rule_save` получает `preview: true` + `issueId`: возвращает matched/skipped,
  итоговый статус, каскад, назначенного актора, guards и уведомления; ничего не пишет.
  Превью использует тот же `resolveFire`/`previewBoardRules`, что и реальный move, поэтому
  не может разойтись с исполнением.
- `issue_move preview` остаётся единственным способом проверить конкретный переход;
  `board_rule_save preview` проверяет правило, а не карточку.

### 3.11. UI: третья проекция доски «Диаграмма»

- Сейчас у доски две проекции — Board и List; добавляем третью — Diagram. Это вид того же
  объекта, а не новая сущность: узлы — статусы, рёбра — переходы правил, данные карточек —
  те же `issue_list`/`issue_get`. Отдельного хранилища, DSL и «графа» в ядре нет.
- Фазы:
  1. read-only живой граф: узлы со счётчиками, карточки в узле, причины из §3.9,
     «застрявшие»/упавшие, cap; event-правила (`issue_created`, `run_settled`, эскалации,
     watchdog) — отдельной боковой панелью, потому что это не переходы.
  2. drill-down: клик по узлу — список карточек; клик по ребру — правило, guards и `ruleTrace`;
     клик по карточке — `issue_get.next`.
  3. маршрут карточки: время и стоимость по узлам, возвраты и повторные входы — ретро-инструмент.
- Возвратные рёбра рисуются как рёбра с пометкой «возврат»; поток не DAG.
- `no_open_blockers` и другие guards показываются на ребре, а не на узле; `blockedReason`
  появляется на входе в узел.
- Ручные статусы (категория без автоматических правил) визуально отличаются от исполняемых.
- `completed-awaiting-transition` — предупреждение, не зелёный `done`: узел показывает
  «прогон закончился, карточка не сдвинулась», и это первый сигнал для watchdog.
- Паритет: то, что человек видит цветом/иконкой, агент читает теми же `reason`/`next`/`ruleTrace`.
- Запрещено: отдельный граф-стор, отдельный DSL, холст как единственный способ авторинга.
  Холст — вид и, позже, удобный редактор над теми же статусами и правилами.

## 4. Данные и контракты

| Место | Изменение |
|---|---|
| `issues` | `status_entered_at` nullable, без backfill (`NULL` = «не стареет до первого перехода»), `client_key`, уникальный индекс `(org_id, board_id, client_key)` |
| `issue_executions` | `outcome`, `stop_reason`, `settled_at`, индекс по `(org_id, issue_id, requested_status, state)` |
| `issue_boards` | `max_runs_per_status` integer default 10 |
| `board_statuses` | `max_runs_per_status` nullable override |
| `escalation_policies` | `status_keys` JSON (набор), `board_id` nullable; пересечение наборов в одном scope валидируется |
| `board_rules` | миграция `run_settled`-правил: `outcomes` + `attempts` в JSON payload |
| контракты | `RunSettledTrigger`, `RuleCondition` (`attempts`), `RuleAction` (`redispatch`), `IssueInactiveReason`, `IssueNext`, `RulePreview`, `IssueCreateBody`, `IssueBoardInput`/`BoardStatusInput`, `IssuePublic`/`IssueDetail`, `EscalationPolicy` (`statuses`, `boardId`), `WorkerOrgOperation` |
| tools | `board_rule_save` (schema/description + `preview`), `board_watchdog_set` (`statuses`), `issue_board_list`, `issue_create`, `board_update`, `board_status_*`, `issue_get` (`reason`, `next`), `issue_export`, `shell_check` |

`lastRun` не хранится отдельной колонкой: это read-model над последним `issue_execution`.
`attempts.rule` тоже считается из `issue_executions.rule_id` (поле уже есть), а не из
`fireTrail`. Так нет второй копии истины и расхождений.

## 5. Этапы

### A. Автономия доски и защита от петель

1. `run_settled.outcomes` (обязательное) + миграция существующих правил + `stopReason`
   в payload + `assign` + `dispatchIfStarted`.
2. Действие `redispatch` для явного повтора того же исполнителя.
3. `issue_executions.outcome/stop_reason/settled_at`; запись идемпотентно по `runId`.
4. `status_entered_at`; один writer на все переходы; для старых карточек `NULL`.
5. `attempts { scope, op, value }` + `attemptsByStatus`/`attemptsByAssignee`/`lastRun`
   в `issue_get`.
6. Occupancy-логика reconciler’а.
7. Safety cap: board-default + status-override, `blockedReason` + fireTrail.
8. `clientKey` на `issue_create` с `created:false`.
9. Схемы и описания tools; `issue_board_list`/`ruleTrace` показывают новые поля.

### B. Время и SLA

1. `issue.status_aged` + набор `statuses` в политике + миграция.
2. Board-scope политики (`board_id`) + `board_watchdog_set` в issues-паке.
3. Subject provider (набор статусов, без пересечений), preview, `issue_get.escalation`;
   `completed-awaiting-transition` попадает под watchdog, если его статус в наборе.
4. Рецепт blocked-SLA в skill/доках; дефолт не создаём.

### C. Наблюдаемость, причины и предпросмотр

1. Закрытый `IssueInactiveReason` + `issue_get.reason`; те же коды в `fireTrail`/`ruleTrace`.
2. `issue_get.next`: `onSettle`, `onStatusEntry`, `watchdog`, `cap`, `reason`.
3. `board_rule_save preview: true` на карточке, без записи.
4. `usage_report` по карточке/прогону, `statusKey`/`nodeId`/`outcome`/`stopReason`.
5. `issue_export` по доске и окну дат.
6. Org-scope для shell-правил в UI, `shell_check` в помощь.
7. Матчер shell: суффикс-матч, `-lc`/wrapper’ы и тесты. Если денежный риск активен —
   этот пункт можно выпустить отдельным security-фиксом раньше остальных этапов.

### D. UI: третья проекция доски

1. Вкладка «Диаграмма» рядом с Board и List; read-only живой граф.
2. Drill-down узла/ребра/карточки; `ruleTrace` и `reason`/`next` на месте.
3. Маршрут карточки со временем и стоимостью; возвратные рёбра.
4. Авторинг на холсте — только после того, как read-only граф доказал паритет с API.

## 6. Что не делаем

- Не добавляем «волну», «узел» и «N3/N5» в ядро.
- Не добавляем второй планировщик и trigger `status_aged` в правила доски: время живёт
  только в эскалации, автору даём board-scope политике.
- Не вводим отдельный исход `stopped`: Stop уже терминально приходит как `cancelled`,
  а `stopReason` остаётся деталью журнала.
- Не добавляем run→node attribution: `runs.on_node_id` уже есть.
- Не пишем исходы в `fireTrail`: это журнал диспетчеризации; исходы — в `issue_executions`.
- Не считаем `attempts.rule` из `fireTrail`: источник — `issue_executions.rule_id`.
- Не считаем попытки лейблами `retry-1`/`retry-2`.
- Не открываем воркерам глобальный список политик эскалации.
- Не делаем молчаливый возврат дубля: только `created:false`.
- Не вводим новый «process guard»; используем `shell-cmd` правила.
- Не добавляем отдельные тулы на каждую бизнес-сущность клиента.
- Не вводим отдельный граф-стор, DSL или «граф» как сущность: Diagram — проекция
  статусов и правил, а не вторая модель.
- Не рисуем граф карточек: узел — статус со счётчиком и списком, иначе не масштабируется.
- Не делаем холст единственным способом авторинга: API и tools остаются первичными.

## 7. Инварианты

| Инвариант | Владелец | Доказательство |
|---|---|---|
| `status_entered_at` меняется при каждом переходе статуса | домен/один writer | тесты move, rule set_status, escalation set_status, create |
| Исход прогона и `stopReason` пишутся ровно один раз на `runId` | `issue_executions` | тест повторного release |
| `attempts` считает терминальные прогоны, включая cancelled, и не считает in-flight | read-model | тест scope status/assignee/rule из `issue_executions` |
| `attempts.rule` не зависит от `fireTrail` | read-model | тест после очистки fireTrail |
| `done` только для терминального статуса; завершённый прогон в рабочем статусе — `completed-awaiting-transition` | reason resolver | тест статусов и исходов |
| `cancelled` матчится только если правило его перечислило | триггер + миграция | тест legacy/new |
| Cap применяется только к автоматическому запуску; status-override сильнее board-default | dispatch/reconciler | тест rule vs explicit, status vs board |
| `clientKey` уникален в рамках доски и не даёт side effects | `issue_create` | тест duplicate + batch |
| `status_aged` требует непустой набор `statuses`, без пересечений в scope, anchor = `status_entered_at` | политика/subject provider | тест claim/anchor/overlap |
| `IssueInactiveReason` — один словарь для `issue_get`/`fireTrail`/`ruleTrace`/UI | reason resolver | тест приоритета причин; blocker + неподходящая метка → `waiting-blockers` |
| `issue_get.next` и `board_rule_save preview` используют тот же движок, что реальный fire | preview use-case | тест «preview = fire» на одном fixture |
| `shell_check` ничего не запускает; deny ловит argv-суффиксы | shell gate | тест «spawn не вызван» + wrappers |
| Diagram читает те же статусы/правила и не имеет своего стора | UI/read-model | тест отсутствия второго источника |
| Миграции идемпотентны и с уникальными версиями | migrations | прогон на чистой и существующей БД |
| Hot path не делает запрос на каждый шаг | rule evaluation | один grouped-запрос на проход |

## 8. Pre-mortem

- **Петли** N3↔N5 и A→B→A: cap + `attempts` + explicit `redispatch`.
- **Воскрешение отменённой карточки**: `cancelled` матчится только по явному списку;
  legacy-правила мигрированы без него.
- **Авторетраи после failed**: occupancy-логика возвращает `settled`, а не dispatch.
- **Guard-block не перезапускается после снятия**: occupancy без исполнения → dispatch.
- **Зелёный `done` на застрявшей карточке**: `done` только терминальный; иначе
  `completed-awaiting-transition` + watchdog этапа B.
- **Счётчик rule обнулился**: считается из `issue_executions.rule_id`, не из `fireTrail`.
- **Причина успокаивает**: фиксированный приоритет, blocker+label → `waiting-blockers`.
- **Двойной счёт попыток**: только терминальные прогоны, без in-flight; scope описан явно.
- **Дубли cron’а**: уникальный индекс + `created:false`; предпроверка не считается защитой.
- **Обход deny**: argv-суффиксы, `-lc`, `xargs`, `env`, `sudo`; тесты + `shell_check`.
- **Волатильность anchor**: `status_entered_at` не зависит от комментариев и правок;
  `NULL` не стареет.
- **Расхождение причины и реальности**: reason resolver — один owner, тест приоритета.
- **Next врёт**: `next` и preview используют реальный fire-движок, а не копию.
- **Граф врёт**: возвратные рёбра, guards на рёбрах, event-правила вне графа, ручные статусы
  визуально отличимы; Diagram не хранит своё состояние.
- **Гонки sweep**: существующий claim; новые действия idempotent по event/run.
- **Перегрузка экспорта**: пагинация и окно дат, не «вся доска за всё время».

## 9. Проверка

- Базовая линия до кода: `biome check .`, полный typecheck, профильные `bun test`.
- После каждого этапа: те же гейты, boot с временным `HARNESYS_HOME` и отдельным портом,
  профильные тесты (не гонка за покрытием).
- Новые тесты только для критичных инвариантов из таблицы (security, occupancy, idempotency,
  миграции, reason parity, preview=fire, отсутствие второго стора у Diagram) — это исключение,
  а не курс на покрытие.
- Перед сдачей — один ручной прогон живого агента по пользовательскому сценарию
  (без пошаговых подсказок): создать/вернуть карточку, упасть прогоном, получить blocked,
  закрыть блокер, увидеть автопереход; отдельно — `shell_check`, повтор `issue_create`,
  `issue_get.next` и `board_rule_save preview`.

## 10. Зафиксированные решения

1. **Cap**: default 10, board-default + status-override, без потолка 100.
2. **clientKey**: этап A, контракт `created:false`; перенос в C — только если задержит A.
3. **Watchdog**: board-scope политике (`escalation_policies.board_id`) + `board_watchdog_set`
   с набором `statuses`; trigger в правилах доски не добавляем.
4. **Попытки**: `scope: status | assignee | rule`, `op` + `value`; источник для всех
   scope — `issue_executions` (для `rule` — `rule_id`), не `fireTrail`.
5. **Исход**: `cancelled` — обычный исход; `stopReason` в payload и журнале; отдельного
   `stopped` нет.
6. **UI**: третья вкладка «Диаграмма» — проекция статусов и правил, без отдельного графа.
7. **Причины**: `done` только терминальный статус; завершённый прогон в рабочем статусе —
   `completed-awaiting-transition`; приоритет фиксирован, blocker+label → `waiting-blockers`.
8. **budget/SLA**: `budgetUsdDaily` owner-only; SLA на blocked настраивается политикой
   после этапа B, а не кодом.

## 11. Порядок работ и параллелизация сабагентов

### 11.1. Правила

- Оркестратор не пишет код: готовит брифы, режет зоны, мержит, гоняет гейты, делает один
  финальный read-only review на этап.
- **Один владелец на шов.** Контракты, миграции, порты и общие типы меняет только seam-агент.
  Остальные агенты не редактируют эти файлы и не создают свои миграции. Общие read-model
  файлы (`get-issue.use-case.ts`, `issue-rule-support.ts`) тоже шов: их правит один агент
  в свою полосу, следующая полоса присылает нужную форму и ждёт, а не пишет параллельно.
- **Зоны непересекающиеся.** В брифе каждого агента — «touch ONLY» список файлов/каталогов.
  Файл, который нужен двум агентам, сначала доводится seam-агентом до интерфейса.
- **Изоляция.** Каждый агент проверяет себя на своём порту с временным `HARNESYS_HOME`;
  живой стенд не трогает. Порт и home — в брифе.
- **Гейты.** После каждой полосы: `biome check`, `tsc --noEmit`, профильные `bun test`,
  boot. После этапа — полный typecheck и один консолидированный fix-pass, без per-task
  ревью-агентов.
- **Параллельность.** Не больше 5 агентов одновременно. Сначала 2 seam-агента, затем
  полосы; всё, что не делит файлы, стартует сразу.

### 11.2. Этап 0 — швы (2 агента параллельно, блокирует всё)

| Агент | Зона | Результат |
|---|---|---|
| 0a Issue/board seam | `packages/contracts/src/{boards,issues,worker-org-operation}.ts`, `packages/harnesys/src/ports/{issue-tracker,issue-board}.ts`, `apps/server/src/app/infra/persistence/schema/org-db.issues.ts`, SQLite/Postgres issue-миграции | Типы `outcomes`, `attempts`, `redispatch`, `stopReason`, `status_entered_at`, `clientKey`, `maxRunsPerStatus`, порт `IssueExecutionPort`; миграция `0067_issue_reliability` |
| 0b Escalation seam | `packages/contracts/src/escalation.ts`, `apps/server/src/app/domain/escalation/*`, SQLite/Postgres escalation-миграции | `issue.status_aged`, `statuses: string[]`, `boardId`, unique/overlap-валидация; миграция `0068_escalation_status_aged` |

0a и 0b не пересекаются по файлам. После merge: полный typecheck и migration-runner тест.
Никакой бизнес-логики на этом этапе.

### 11.3. Этап A — полосы (стартуют после 0a)

| Полоса | Зона | Зависит | Результат |
|---|---|---|---|
| A1 Execution journal | `apps/server/src/app/application/issues/{release-issue-execution,issue-run-outcome}.ts`, `infra/org-sqlite/issue-execution.adapter.ts`, `infra/runtime/{observe-run-terminal,recover-issue-executions,ingest-run-event}*`, `application/fleet/ingest-run-event.use-case.ts` | 0a | `outcome/settled_at/stop_reason`, идемпотентная запись по `runId`, `attempts` read-model из executions |
| A2 Issue persistence | `apps/server/src/app/domain/issue/{issue,issue-repository}.ts`, `infra/org-sqlite/issue-repository.adapter.ts`, `application/issues/{issue-mappers,get-issue.use-case}.ts`, `issue-rule-support.ts` | 0a | `status_entered_at` одним writer’ом, `clientKey` в адаптере, `attemptsByStatus/ByAssignee/lastRun` в `issue_get`; владелец `get-issue`/`issue-rule-support` на этап A |
| A3 Rule semantics | `apps/server/src/app/domain/issue/{rule-engine,rule-engine.conditions,rule-engine.types,resolve-fire}.ts`, `application/issues/{save-board-rule,run-settled-rules,persist-rule-outcome,issue-rule-fire}.ts` | 0a | `outcomes`, `attempts` condition, `redispatch`, `assign` + `dispatchIfStarted`, `stopReason` |
| A4 Dispatch safety | `application/issues/{dispatch-issue-execution,dispatch-assigned-agent,reconcile-issue,reconcile-issue-state}.ts`, `infra/org-sqlite/board-repository.adapter.ts` | A1, A2 (интерфейсы из 0a) | occupancy `settled`, cap board/status, `blockedReason`, fireTrail `suppressed` |
| A5 Create idempotency | `application/issues/create-issue.use-case.ts`, `infra/runtime/packs/org-issue.port.ts`, `packages/harnesys/src/packs/issues/create-issue-workspace-tools.ts` | A2 (колонка/уникальность) | `clientKey`, `created:false`, batch `duplicates`, без правил/dispatch |
| A6 Pack schemas/docs | `packages/harnesys/src/packs/issues/{create-issue-rule-tools,create-board-status-tools,create-issue-meta-tools,index}.ts`, `apps/server/assets/skills/{issue-ops,harnesys-system/references/tools}.md` | 0a, A3/A4 (имена полей) | Схемы `board_rule_save`, `board_status_*`, `issue_create`, `board_update`; описания и skill-доки |
| A0 Integration | Merge A1–A6, конфликты швов, полный typecheck, boot | A1–A6 | Зелёный этап A, один review, один fix-pass |

A1–A5 стартуют параллельно; A4 читает интерфейс attempts из 0a и не ждёт реализации A1.
A5 может начать use case/tool сразу, а адаптер `clientKey` доводит после A2.
A6 стартует после 0a, но финальные описания синхронизирует после A3/A4.

### 11.4. Этап B — время (стартует после 0b, параллельно A)

| Полоса | Зона | Зависит | Результат |
|---|---|---|---|
| B1 Escalation core | `application/escalation/*` (кроме preview/tool), `infra/escalation/*` | 0b | `status_aged` subject provider, набор статусов, sweep/claim |
| B2 Watchdog surface | `application/escalation/{preview-escalation-policy,escalate-issue}*`, `packages/harnesys/src/packs/issues/board-watchdog*`, `application/issues/get-issue.use-case.ts` | B1, A2 (get-issue) | `board_watchdog_set`, `issue_get.escalation`, preview |
| B3 Docs | `assets/skills/{issue-ops,org-admin}*` | B1/B2 | Рецепт blocked-SLA, описание набора статусов |

B1 стартует после 0b; B2 после B1; B3 после B2. B можно вести одновременно с A, если
A2 уже добавил `status_entered_at` в домен (интерфейс из 0a).

### 11.5. Этап C — причины, next, usage, shell (часть стартует сразу)

| Полоса | Зона | Зависит | Результат |
|---|---|---|---|
| C1 Reason resolver | `application/issues/{issue-reason,get-issue.use-case}*`, `domain/issue/*reason*`, contracts — только через seam-агента 0a | A1/A2/A4, после B2 по `get-issue` | `IssueInactiveReason`, приоритет, blocker+label → `waiting-blockers` |
| C2 Next + preview | `application/issues/{preview-board-rules,issue-next}*`, `packages/harnesys/src/packs/issues/create-issue-rule-tools.ts` | C1, A3, A6 (после правок rule tool) | `issue_get.next`, `board_rule_save preview` |
| C3 Usage/export | `application/usage/*`, `infra/usage/*`, `packages/harnesys/src/packs/manager/*`, `issue_export` | A1 (`stopReason`) | `groupBy: issue|run`, `statusKey/nodeId/outcome/stopReason`, экспорт по доске/окну |
| C4 Shell security | `packages/harnesys/src/packs/shell/{shell-gate,shell-chain,command-glob}.ts`, `packs/shell/shell.ts`, UI `features/manage-agent/ui/*` | нет | argv-суффиксы, `-lc`, `shell_check` без spawn, org-scope |
| C0 Integration | Merge C, полный typecheck, boot | C1–C4 | Зелёный этап C |

C4 можно запускать в день 0: он не зависит от доски. C3 можно начинать после 0a,
`stopReason` добавить после A1. C1/C2 — после A4.

### 11.6. Этап D — UI «Диаграмма» (read-only можно начинать рано)

| Полоса | Зона | Зависит | Результат |
|---|---|---|---|
| D1 Graph read model | `apps/webui/src/features/manage-issues/{model,api}/**` | существующие `issue_board_list`/`issue_list` | узлы=статусы, рёбра=правила, без своего стора |
| D2 Tab + layout | `apps/webui/src/features/manage-issues/ui/**` | D1 | третья вкладка Board/List/Diagram, возвратные рёбра, guards на рёбрах |
| D3 Drill-down | `apps/webui/src/features/manage-issues/ui/**` | C1, C2, D2; после D2 | клик по узлу/ребру/карточке, `reason`/`next`/`ruleTrace` |
| D4 Route/cost | `apps/webui/src/features/manage-issues/ui/**` | C3, A1, D3 | маршрут карточки по узлам со временем и стоимостью |
| D0 Integration | Merge D, webui build, визуальная проверка | D1–D4 | Зелёный этап D |

D1 можно начинать в день 0 на существующих endpoint’ах; D2 — после D1. Цвета причин и
drill-down добавляются после C. D не блокирует A/B/C.

### 11.7. Критический путь и старт

1. **День 0:** 0a, 0b, C4, D1 — четыре независимых агента.
2. **После 0a:** A1–A5 (до 5 одновременно) + C3; A6 после стабилизации имён.
3. **После 0b:** B1, затем B2/B3 — параллельно A.
4. **После A4:** C1, затем C2; после C1/C2 — D3.
5. **После C3/A1:** D4.
6. **Интеграции:** A0 → B0 → C0 → D0, каждая с полным typecheck и boot.

Максимум 5 одновременных агентов. Если полоса ждёт шов — она не стартует, а не «делает
свой вариант».

### 11.8. Шаблон брифа сабагента

- Прочитать `PLAN.md`, «Architecture Standards (Clean Architecture, DDD, SOLID, DRY)» и
  «Engineering Discipline»; невыполнимо — остановиться и вернуть варианты.
- «Touch ONLY: …». Не менять контракты/миграции/порты вне зоны; не трогать живой стенд.
- Проверить: `bunx biome check .`, `bun run --cwd apps/server typecheck` (или пакет),
  профильные `bun test`, boot с временным `HARNESYS_HOME` и своим портом.
- Отчёт: точные файлы, изменённые типы/порты, удалённые тесты, результаты гейтов,
  отклонения от плана. Зелёные гейты не отменяют архитектурный review.
- Запрещено: hand-fix того, что делает `lint:fix`; временные флаги/шимбы; обход шва
  через consumer; `git stash`; любые действия на живом стенде.

### 11.9. Интеграционные ворота

- После каждой полосы: гейты + boot; после этапа — полный typecheck, профильные тесты,
  один read-only review всего диффа и один консолидированный fix-pass.
- Перед этапом D — ручная проверка паритета: `reason`/`next`/`ruleTrace` одинаково
  читаются агентом и показываются на диаграмме.
- Перед сдачей этапа A/B — один живой агентский сценарий по правилам «Done»:
  без пошаговых подсказок, маркеры — пользователю отдельно.

Сначала важный контекст по текущему состоянию репозитория: в рабочем дереве сейчас много незакоммиченных изменений, в основном вокруг skills v2 (`skills_list` с keyset-пагинацией, новый `load_skill`, `modeSkills`, org-настройки `skillsV2/skillsPolicy/skillsEnabled`) и асинхронных path/fs-адаптеров. Релевантные для основного диагноза файлы (`packs/agents/*`, `mode-input.ts`, `packs/workflows/*`, `budgeted-page.ts`, `packs/*`, `presets`, `contracts/src/presets.ts`) в этой волне не менялись, поэтому предыдущие находки остаются в силе. Но два вывода нужно скорректировать: `list_skills` уже перекрывается новым `skills_list` из skills-v2, а Genie/skills-часть нельзя менять в отрыве от этой переработки.

Ниже — пересобранный список гэпов и решений с критикой собственных предложений: что именно сломано, почему это важно для AX, где можно принять поспешное решение и как правильно.

## P0 — режимы и self-administration

### 1. `agent_change_set.changes.modes` отсутствует в published JSON-схеме
**Факт:** `CHANGE_FIELDS` содержит `modes`, описание и сервер (`agent-change-patch.ts:269`) его поддерживают, включая `validateModes` и проверку расширения через профили всех режимов. Но в `input.properties.changes.properties` поля `modes` нет, а `additionalProperties: false` означает, что Ajv отклонит вызов. Модель не видит и форму объекта режима.

**Почему это плохо:** это не косметика, а разрыв исполняемого контракта. Агент следует описанию, но получает schema error; при этом серверная часть уже готова, то есть мы теряем функциональность из-за слоя описания инструмента.

**Критичный нюанс, который нельзя пропустить:** если просто добавить `modes`, появится новый способ удалить локальный режим, на который указывает `defaultModeId`. Сейчас `modes_delete` отдельно передаёт `{ modeId: null }`, а `agent_change_set` этого не делает — можно получить агента с висящим `defaultModeId` и dead ref. Нужно явно определить поведение: **отклонять** такой change-set с actionable ошибкой («удаляется режим X, который является default; передайте modeId: null или другой режим») либо явно очищать/менять `modeId` в том жеChanges и отражать это в diff. Я бы выбрал явный отказ: меньше скрытых побочных эффектов и проще revert.

**Ещё нюанс по составу полей:** в схему нужно включить только те поля, которые сервер реально валидирует и рантайм применяет: `id`, `name`, `description`, `instructions`, `skills`, `tools`, `permissions`, `exposure`, `exposureDefault`. `packs` и `disabledTools` сервер сейчас пропускает без такой же строгой валидации/тестов на expansion gate; не стоит добавлять их в публичную схему в этом же инкременте без отдельного разбора.

**Что сделать:** единая JSON-схема режима (один источник правды) + `modes: array|null` в `agent_change_set` + тест инварианта «каждый `CHANGE_FIELD` есть в properties» + тесты через реальный `validateToolInput`/Ajv и интеграционный тест, что `exposureDefault: deferred` действительно делает инструменты deferred в следующем прогоне.

### 2. `modes_create/modes_update` не принимают `exposure`/`exposureDefault` (и это шире, чем кажется)
**Факт:** `ModePatch`, `MODE_PROPERTIES`, `parseModePatch`, `applyModePatch`, `presetBody` в `mode-input.ts` не содержат `exposure` и `exposureDefault`. Сервер (`agent-change-modes.ts`) их уже валидирует, маппер `agent-definition.mapper.ts` читает из `modesJson`, а `capability-set.ts` применяет в `applyMode`. То есть серверная и рантайм-части готовы, теряет именно tool-слой. При этом `parseModePatch` не просто не пропускает поля — он о них не знает и молча их выбрасывает, что хуже явной ошибки.

**Дополнительные ловушки, которые я в прошлом ответе не выделил достаточно:**

- `mode-input.ts` общий для локальных режимов (`modes_*`) и org-пресетов (`mode_presets_*`), но их контракты различаются: в `packages/contracts/src/mode-presets.ts` у пресета есть `exposure`, но нет `exposureDefault`; у локального `AgentModeDefinition` есть и то и другое. Если просто добавить `exposureDefault` в общий `MODE_PROPERTIES`, tool-схема пресета начнёт обещать поле, которого контракт пресета не принимает (Zod может молча срезать). Нужно либо расширить контракт/сервер пресетов `exposureDefault` (если это нужно продукту), либо разделить схему локального режима и пресета. Нельзя оставлять общую схему с расхождением по молчаливому срезанию.
- `applyModePatch` при обновлении должен **сохранять** существующие `exposure`/`exposureDefault`, если поле не передано. Если просто добавить поля в `ModePatch`, но забыть скопировать их из `current` в `next` в начале `applyModePatch`, любой `modes_update` по `instructions`/`tools` будет незаметно стирать per-mode exposure. Это прямой data-loss баг — нужен тест «обновление другого поля не затирает exposure».
- `exposure` в пресетах контракт уже поддерживает, значит `mode_presets_create/update` сейчас тоже не могут его выставить из-за `mode-input.ts`, хотя сервер (`create-mode-preset.use-case.ts`) его принимает. Это отдельный подтверждённый гэп в той же точке.

**Почему это важно:** без per-mode `exposureDefault` агент не может собрать deferred-схему режима, а именно это даёт основной выигрыш по токенам промпта. Без `exposure` нельзя точечно переопределить direct/deferred в режиме.

### 3. Тупик с режимами у сабагентов: здесь нельзя рубить с плеча
**Факт:** при создании сабагента `forbiddenPack: 'agents'` запрещает весь пак `agents`, а песочница рантайма удаляет все инструменты с `group: 'agents'` (`capability-set.ts:499-513`, `filteredDiscover` — там же). Это шире заявленного в документации «delegation tools forbidden»: под запрет попадают и read-only `agents_get`/`agents_list`/`tools_catalog`, и `modes_*`, и `agent_change_set`.

**Но просто «разрешить `modes_*` сабагентам» — поспешное решение.** Причины:
- изменение режима у сабагента — это self-administration: `agent_change_set`/`modes_*` при расширении создают pending owner approval и парковку через `AskUserInterrupt`; в песочнице сабагента отдельная семантика (`delegated_ask`, отсутствие интерактивного пользователя). Надо отдельно проверить и покрыть тестами, что approval-парковка из sandbox-ребёнка не приводит к зависшему `needs_input` или потерянному approval.
- разрешение только `modes_list` безопасно как discovery, но бесполезно без write-пути; разрешение всех `modes_*` открывает изменение и чужих агентов (через approval), и собственных режимов.
- у сабагента могут быть свои `modesJson`, скопированные при создании, и self-narrowing может применяться сразу — это меняет контракт песочницы, а не только список тулов.

**Правильный порядок:**
1. Закрыть P0-1/P0-2 — тогда основной агент получает полноценный путь через `agent_change_set.changes.modes` и/или `modes_create/update`. Это снимает реальный тупик без ослабления sandbox-политики.
2. До изменения политики держать `modes_create/update` (или `agent_change_set`) в allowlist оркестратора; помнить, что `modes_list` исключён из mode-trim, а `modes_create/update` — нет, поэтому узкий allowlist режима может снова их спрятать.
3. Если продукту действительно нужно управление режимами из сабагентов — сделать явную политику: отдельный список запрещённых delegation/mutation-тулов вместо запрета всей группы `agents`, отдельные тесты на approval-поведение в sandbox и документацию. До этого — не расширять молча.

Отдельно: документация сейчас врёт про «delegation tools». Если политика остаётся широкой, нужно честно написать «agents pack/group недоступен сабагентам», иначе агенты будут пытаться обойти запрет.

## P1 — конфиг агента и toolOutput

### 4. `agents_get` не отдаёт `config`/`toolOutput`, а семантика `agents_update.config` неоднозначна
**Факт:** `agentDetailsOf` не включает `config`/`toolOutput`. При этом:
- tool-путь `agents_update` (`org-agent-patch.ts:45-52`) делает **shallow merge** `patch.config` поверх `agent.config`: верхнеуровневые ключи сохраняются, но вложенные объекты (например `toolOutput`) заменяются целиком;
- REST-путь `UpdateAgentUseCase` присваивает `config` из тела без merge (UI сам читает текущий `config` через GET и собирает полный объект);
- `agents_update.config` — свободный `type: object` с runtime-отказом для owner-ключей; агент не знает допустимый набор ключей, пока не получит ошибку.

**Почему это плохо:** агент может писать `toolOutput`, но не может прочитать текущее значение, а при частичном патче вложенного объекта рискует потерять `redactSecrets` или другие поля. Это классический write-only API.

**Критика моего прошлого предложения «просто вернуть config в agents_get»:** возвращать сырой `config` целиком — плохая идея. Там лежат `graphJson`, `modesJson`, `toolsJson`, `capabilitiesJson` — это дубли уже структурированных данных `agents_get`, потенциально большой payload (снова тяжёлый ответ) и внутренние owner-настройки. Правильнее:
- добавить в `agents_get` `sections[]` для управления размером и **явное типизированное поле `toolOutput`** (или отдельную секцию `config` с whitelist безопасных ключей, а не сырой объект);
- в `agents_update` либо добавить типизированное `toolOutput` с определённой merge-семантикой, либо описать `config` разрешёнными ключами и зафиксировать документированное shallow-merge поведение;
- не менять REST-семантику вслепую: UI рассчитывает на замену config целиком; если унифицировать, нужно отдельно спроектировать способ очистки ключей;
- провалидировать `toolOutput` контрактом (сейчас `toolOutputFromConfig` просто кастит объект, без проверки типов/положительных чисел — `resolveToolOutputSettings` молча fallback-ит невалидные значения).

**Важно:** в существующих `apps/server/assets/presets/agents/{coder,general,reviewer}/config.json` уже есть `"toolOutput": { "redactSecrets": true }`, но `AgentPresetBodySchema` его **не содержит**, поэтому при сидировании пресетов Zod молча выбрасывает это поле. Это не будущая задача, а текущая потеря настройки redaction у трёх системных пресетов. Это нужно исправить вместе с темой пресетов.

### 5. Про `toolOutput {maxChars 12000, headChars 6000, tailChars 3000}` — не менять глобальный дефолт вслепую
**Факт:** текущие глобальные дефолты — `30000/8000/8000` (`constants.ts:47-49`). Глобальное снижение `maxChars` до 12k ударит не только по «тяжёлым list-тулам»: `read_file` умеет читать до 64k символов (и имеет собственные `offset/limit`), и его ответы начнут обрезаться в 12k везде, ухудшая работу coding-агентов. `keepsFullOutput` сейчас исключает только `load_skill`/`Skill`.

**Правильное решение:** для Genie/аналогичных оркестраторов, которые почти не читают файлы сами, выставить `toolOutput` в пресете (после починки preset-схемы) или дать явную документированную настройку; глобальный дефолт менять только после отдельных замеров и с учётом `read_file`/shell/file-инструментов. И основную экономию получать не глобальным обрезом, а per-tool `compact`/`sections`/`limit` + структурным ответом.

## P1 — тяжёлые ответы и бюджет тулов

### 6. Системная проблема: у тулов нет доступа к эффективному бюджету `toolOutput`
**Факт:** `ToolContext` не содержит `toolOutput`/resolved settings; `buildBudgetedPage` вызывается с `DEFAULT_TOOL_OUTPUT_MAX_CHARS` (30k) в `tools_catalog`, `issue_list`, `load_tools`. То есть даже существующая пагинация не уважает per-agent настройку `maxChars`, а `presentToolOutput` всё равно потом режет результат по `headChars/tailChars` как plain-text JSON.

**Дополнительные ловушки `buildBudgetedPage`:**
- если первая строка больше бюджета, она всё равно включается (`rows.length > 0` проверяется только для последующих), после чего финальный clip режет её посередине;
- `PAGE_ENVELOPE_RESERVE_CHARS=2048` и `rowChars=JSON.stringify(row,null,2).length` — эвристика; реальный размер после добавления envelope/redaction может отличаться;
- не все «list-тулы» — плоские массивы: `agents_list` возвращает сгруппированный объект `{agents, subagents, otherSubagents?}`, `issue_list` уже имеет свою envelope-семантику, `workflow_list`/`threads_list` требуют решить, что считать страницей и как сохранять `current`/группы.

**Вывод:** «провести `buildBudgetedPage` через все list-тулы + fields-проекцию» — это слишком грубое решение. Нужно:
- либо честно пробросить resolved `toolOutput` в контекст выполнения тулов (или в момент создания pack-контекста), либо не делать вид, что бюджет персональный, и явно разделить «бюджет ответа эквивалентен настройке агента» и «финальный safety clip»;
- для каждого тяжёлого тула проектировать контракт отдельно: `compact`/`sections`/`include`/`limit` с понятным envelope и `nextOffset`;
- не вводить один универсальный `fields`-параметр для всех тулов без стабильных путей и отдельного дизайна: это легко превращается в скрытый API и ломает типы/подсказки модели. Лучше курируемые `compact`/`summary`/`sections`.

### 7. Конкретные тяжёлые тулы: что менять и с какими оговорками
- **`workflow_list`** — самый явный выигрыш: сейчас возвращает `WorkflowDefinition` с полными `activeVersion`/`draft` (включая `spec`). `workflow_get` уже предназначен для полного спека. Менять нужно **на уровне tool-проекции**, не ломая REST `listWorkflows` (он делит контракт/порт). Нужно решить: делать summary поведением по умолчанию (наиболее полезно для AX, но меняет форму ответа инструмента; обновить описание/скилы/тесты) или оставить full по умолчанию и добавить `compact` (безопаснее, но агент может не использовать). Рекомендую summary по умолчанию с сохранением ключевых metadata (`id/name/slug/status/activeVersionId/draftVersionId/versionCount/runCount`) и явным `includeSpec`/переходом в `workflow_get`; серверную оптимизацию (не грузить все версии из БД) — вторым шагом.
- **`workflow_status`** — добавить `include[]` (`run`, `steps`, `humanTasks`, `amendments`, `artifacts`) и `stepLimit/stepOffset` (при обрезании steps отдавать `stepsTotal/nextStepOffset`). Для совместимости можно сначала оставить полный набор по умолчанию, но описание и скилы должны вести к узкому вызову; решение о смене дефолта — отдельное.
- **`agents_list`** — сначала `summary: true`/`compact` (сейчас строка тащит tools/skills/permissions/budget/model/hooks), это даёт экономию без ломки группировки. Пагинацию через `limit/offset` нужно определить отдельно: плоский offset по группам неочевиден. Либо `limit` на группу, либо явный порядок обхода `agents → subagents → otherSubagents` и `nextOffset` в flattened-пространстве. Нельзя просто навесить `limit` на массив и потерять смысл групп.
- **`agents_get`** — `sections[]` (identity, instructions, budget, permissions, skills, tools, modes, grants, verification, toolOutput/config curated) + `grantsLimit/grantsOffset/grantsFilter` (query, state, exposure, source, group). grants сейчас до 75 КБ — это главный кандидат на пагинацию/фильтр; но перед/после `agent_change_set` агенту нужен capability delta, поэтому `verification` и default/краткая сводка grants должны оставаться доступными.
- **`automation_kind_list`** — `compact` (без `configFields`/`actions`) или `detail:false`, но **не убирать `configFields` из дефолта**, потому что `automation_create` требует их знать; compact — осознанный выбор для обзора. `automation_list` — `limit/offset/compact`.
- **`threads_list`** — `limit/offset/compact` (compact без полного `members`), но обязательно сохранить discoverability текущего чата: если пагинация прячет текущий thread, это ломает навигацию; можно всегда включать `current` или отдавать `currentThreadId` отдельно.
- **`issue_get` / `board_flow_get`** — `include[]`; у `issue_get` — comments/subtasks/dependencies/attachments/rules/scriptRuns/next/dispatch; у `board_flow_get` — nodes/edges/scripts/workflows; `warnings` и `mode` логично оставлять всегда, потому что ради них тул и вызывают.
- **`workflow_templates_list`** — по сути тот же класс, что `workflow_list`: возвращает полный `spec` каждого шаблона. Я бы поднял приоритет: `compact`/summary (id, source, name, description, tags) + `spec` только по запросу или через `workflow_template_instantiate`/отдельный detail.
- **P2-тулы** (`knowledge_read`, `dashboard_catalog_get`, `pin_list`, `org_member_list`, `mcp_list`, `usage_report`, `list_skills`): можно делать после P0/P1. У `knowledge_read` `offset/maxChars` нужно проектировать с сохранением метаданных о полном размере (`totalChars`, `nextOffset`), а не просто резать текст. У `dashboard_catalog_get` — `summary` без query/response JSON Schema. У `usage_report` — `limit/offset` для `groupBy=run` с `total`. `list_skills` сейчас перекрывается новым `skills_list` из незакоммиченной skills-v2 (там уже есть keyset pagination `after/limit`); не дублировать работу, а решить, останется ли legacy `list_skills` после rollout `skillsV2` (флаг org сейчас default false).

### 8. Структурный clip: только safety net, не замена проекциям
**Факт:** `presentToolOutput` режет `serializeToolOutput(value)` по символам `headChars/tailChars` — модель получает невалидный JSON, если результат объектный/массивный.

**Критика предложения «резать структурно»:** generic-структурный резчик легко создаёт новую проблему — отдаёт валидный на вид JSON, в котором массивы/строки молча укорочены, и агент может принять неполные данные за полные. Поэтому:
- основной путь — per-tool `compact`/`sections`/`limit` с явными `total/nextOffset/note`;
- fallback `presentToolOutput` должен сохранять **валидность** и **явно маркировать** усечение (`_truncated`, `_omitted`, `_fullOutputPath/savedTo`), не менять без пометки семантические поля; для строк (read_file/shell) оставить head/tail, для объектов/массивов — структурный preview только с явными маркерами;
- порядок redaction: сейчас `safe` получается redact-ом сериализованной строки, и spill пишет именно `safe`. Структурный preview обязан сохранить это свойство: нельзя показывать/сохранять секреты из preview или spill; нужно тестировать объекты с секретами;
- при отсутствии возможности spill (нет `threadDir/cwd/sessionId`) нельзя терять данные молча — сообщение должно явно говорить, что полный вывод недоступен, и preview должен быть консервативным.

## P2 — пресеты, Genie, бандлы, документация

### 9. Preset-схема молча теряет поля — это реальный баг
**Факт:** `AgentPresetBodySchema` не содержит `toolOutput`, `modes`, `defaultModeId`. `system-presets-seed.ts` парсит `config.json` через Zod, который по умолчанию **срезает** неизвестные ключи. Поэтому:
- уже существующие `toolOutput.redactSecrets` в `coder/general/reviewer` пресетах не доходят до созданного агента;
- добавление `modes`/`toolOutput` в `genie/config.json` без расширения схемы и `presetToCreateBody` будет молча проигнорировано.

**Что сделать:** добавить в контракт пресета и маппинг `presetToCreateBody` поля `toolOutput`, `defaultModeId`, `modes` (и при необходимости `exposure/exposureDefault`), провалидировать их и покрыть тестами `readBundledPresets` → `presetToCreateBody` → созданный агент реально имеет modes/toolOutput. Отдельно для системных ассетов полезно логировать неизвестные ключи или сделать asset-схему strict, чтобы будущие опечатки не превращались в тихую потерю настроек (для пользовательских legacy-пресетов осторожнее — там `.strict()` может сломать импорт).

### 10. Genie и скилы: тут есть зависимость от незакоммиченной skills-v2
- `board-playbook` и `eval-playbook` уже лежат в `apps/server/assets/skills/` — их не нужно добавлять, нужно решить, включать ли их в `skills` Genie или в конкретные режимы.
- Сокращение `skills` Genie до `["harnesys-system"]` — не нейтральное изменение: в legacy-режиме (`skillsV2=false`, сейчас дефолт org) `effectiveSkillRegistry` фильтрует fs-скилы по `def.skills`, а `modeSkills` в legacy-каталоге не подмешиваются так же, как в v2. Поэтому Genie может потерять доступ к `agent-creator`, `workspace-ops`, `automations`, `issue-ops` и т.д. до включения `skillsV2`. Нужно сначала проверить поведение mode skills в обоих режимах и принять решение вместе с владельцем rollout-флага; не менять список скилов «на глаз».
- Team-пресетов в поставке нет — подтверждено, это скорее продуктовая задача, не баг.
- Agent Bundle не переносит память/пины — подтверждено. Это разумное ограничение (память/пины — состояние org/агента, а не конфиг); нужно лишь явно задокументировать в UI/экспорте, что входит в бандл, чтобы не было ложных ожиданий.

### 11. Документация — часть контракта
Нужно обновить в тех же изменениях:
- `harnesys-system/references/tools.md`: `agent_change_set` сейчас не упоминает `modes` в списке capability-полей; `modes_*` не описывают `exposure/exposureDefault`; описания list-тулов должны отражать новые параметры/дефолты;
- `agent-creator/SKILL.md` (раздел self-administration) — тоже без `modes`;
- `modes_list`/`modes_create`/`modes_update` descriptions, описания `agents_get`/`agents_list` и `toolOutput`;
- тесты схем/контрактов должны ловить расхождение `CHANGE_FIELDS` ↔ JSON-schema, `MODE_PROPERTIES` ↔ `ModePatch`/`presetBody`, preset schema ↔ asset config keys.

## Что я бы не делал (поспешные решения)

1. Не пробрасывать `buildBudgetedPage` «во все list-тулы» без проектирования формы ответа: сгруппированный `agents_list`, `issue_list` и `workflow_list` имеют разные контракты, а единый `fields`-параметр добавит хрупкость.
2. Не снижать глобальный `toolOutput.maxChars` до 12k: это ударит по `read_file` и другим файловым инструментам. Сначала — per-agent/preset настройка и per-tool проекции.
3. Не разрешать сабагентам весь `agents` pack ради обхода nesting ban: нужно либо чинить основной путь через `agent_change_set.changes.modes`, либо проектировать узкую allowlist-политику и проверять approval/park в sandbox.
4. Не добавлять `packs`/`disabledTools` в mode-схему до серверной валидации и тестов expansion gate.
5. Не возвращать сырой `config` в `agents_get`: это раздует ответ и задублирует graph/modes/tools; нужен типизированный `toolOutput`/curated section.
6. Не менять REST-форму `workflow_list`/`agents_get` по умолчанию, если это ломает API/UI-консьюмеров; проекции и pagination можно вводить на tool-слое с явным контрактом.

## Предлагаемый порядок работ и обязательные проверки

**Инкремент 1 (P0, режимы):**
- общая схема режима + `agent_change_set.changes.modes` + `exposure/exposureDefault` в `modes_create/update` и пресетах (с разделением там, где контракты различаются);
- сохранить существующие поля в `applyModePatch`, защитить orphan `defaultModeId`;
- Ajv-тесты published schemas, интеграционные тесты deferred-схемы и approval-gate при self-расширении;
- обновить tool descriptions + skills references.

**Инкремент 2 (конфиг и пресеты):**
- `agents_get`: `sections[]` + типизированный `toolOutput`;
- `agents_update`: определённая семантика `toolOutput`/`config`, валидация `toolOutput`;
- исправить `AgentPresetBodySchema`/`presetToCreateBody`, чтобы существующий `toolOutput` не терялся, и добавить `modes/defaultModeId`; тесты на системные ассеты.

**Инкремент 3 (бюджет ответов):**
- решить, как тулы получают эффективный `toolOutput` (предпочтительно — через контекст выполнения);
- `workflow_list` summary/compact + `workflow_status` include/stepLimit + `workflow_templates_list` compact/summary;
- `agents_list` summary и пагинация с учётом групп; `agents_get` grants pagination/filter;
- затем `automation_*`, `threads_list`, `issue_get`, `board_flow_get` и P2-тулы; `list_skills` — только после решения по skills-v2.

**Инкремент 4 (safety net):**
- структурный clip в `presentToolOutput` с явными маркерами, сохранением redaction/spill и тестами на объекты/массивы/строки.

Перед реализацией нужно зафиксировать четыре решения: (1) политика сабагентов — оставляем широкий запрет или вводим узкий allowlist с проверкой approval в sandbox; (2) дефолт `workflow_list` — summary по умолчанию или opt-in compact; (3) объём `config` в `agents_get` — явный `toolOutput` или curated config section; (4) rollout-режим skills-v2 и состав `skills` Genie. Эти развилки влияют на контракт и миграцию, и без них я не стал бы менять соответствующие места в коде.

---

Фоновый grep подтвердил расхождение, о котором говорил выше: в документации (`runtime.md`, `agent-creator/SKILL.md`) и в тексте ошибки `agent-create-input.ts:66` написано только про «delegation tools / nesting ban», а фактический код (с учётом текущих правок `capability-set.ts`, строки ~516 и ~815) режет всю группу `agents` в sandbox. Это усиливает пункт P0-3: нужно либо сузить фактический запрет до явного списка delegation-инструментов с тестами, либо честно обновить текст ошибки и документацию под текущую широкую политику.

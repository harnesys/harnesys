# Workflow sandbox — изолированный QuickJS-WASM

Модуль для исполнения чистых `transform`-функций и `expression`-выражений workflow-шагов.
Каждая оценка создаёт свежие `QuickJSRuntime` и `QuickJSContext` в WebAssembly; между
вызовами нет общего состояния, а хост-объекты (fs, network, process, env, require/import,
Bun/Node globals) в песочницу не передаются.

## Рантайм и зависимости

- Движок: **QuickJS** в WebAssembly, синхронное исполнение внутри вызова.
- Пакеты (точные версии):
  - `quickjs-emscripten-core@0.32.0`
  - `@jitl/quickjs-singlefile-cjs-release-sync@0.32.0` — singlefile-вариант с вшитым WASM
    (не читает `.wasm` с диска во время работы, подходит для сборки/запуска одним файлом).
- Версия QuickJS в варианте: `2025-09-13+f1139494` (см. описание variant-пакета).
- Экспортируемая метаинформация: `SANDBOX_RUNTIME`.

Модуль синхронно исполняет код внутри одного WASM-модуля, но инициализация WASM-модуля
асинхронна, поэтому публичные функции возвращают `Promise`.

## API

```ts
evaluateTransform(
  source: string,
  context: unknown,
  options?: SandboxOptions,
): Promise<unknown>

evaluateExpression(
  expression: string,
  context: unknown,
  options?: SandboxOptions,
): Promise<unknown>
```

Ошибки — всегда `SandboxError` (см. ниже); успешный результат — JSON-значение
(`null | boolean | number | string | array | plain object`).

### `evaluateTransform`

`source` — **тело функции** на JS. Функция получает один аргумент `ctx` — копию
`context` внутри песочницы — и должна вернуть JSON-значение через `return`.
Код выполняется в strict mode.

```ts
const result = await evaluateTransform(
  `const scores = input.items.map((x) => x.score);
   return { max: Math.max(...scores), count: scores.length };`,
  { input: { items: [{ score: 2 }, { score: 5 }] } },
);
// { max: 5, count: 2 }
```

### `evaluateExpression`

`expression` — одно JS-выражение (можно с IIFE). Возвращаемое значение сериализуется как
JSON. Выполняется в strict mode.

```ts
const ok = await evaluateExpression(
  `steps.plan.output.verdict === 'ok' && input.count > 0`,
  { input: { count: 3 }, steps: { plan: { output: { verdict: 'ok' } } } },
);
// true
```

### Контекст

`context` должен быть plain JSON-объектом (не массивом, не `null`, не классом/`Date`).
Поддерживаются: `null`, boolean, конечные числа, строки, массивы, plain-объекты.
`undefined` в объектах пропускается, в массивах превращается в `null` (семантика
`JSON.stringify`). Отклоняются с кодом `invalid_input` и `path` (`$.input.items[0]`):

- циклы, функции, symbol, bigint, `NaN`/`Infinity`;
- непростые объекты (`Date`, `Map`, `Set`, классы);
- вложенность глубже 64 уровней;
- превышение `maxInputBytes`.

Внутри песочницы:

- каждый ключ контекста, являющийся валидным JS-идентификатором и не входящий в
  зарезервированный список, доступен как глобальная переменная (`input`, `steps`, `item`,
  `index`, `items` …);
- полный контекст всегда доступен как `ctx`, в том числе `ctx['foo-bar']` для
  неидентификаторов;
- `undefined` и зарезервированные имена (`process`, `Function`, `Date`, `now`, `random`,
  `__proto__` и т.п.) из контекста не переопределяют глобалы/хелперы песочницы; их можно
  прочитать через `ctx.<key>`.

### Детерминированный контекст

Реальных часов и недетерминированного `Math.random` в песочнице нет.

| Глобал | Семантика |
|---|---|
| `now` | число epoch ms из `options.now` (по умолчанию `0`) |
| `nowIso` | ISO-строка для `now` |
| `random()` | seeded PRNG (mulberry32), возвращает `[0, 1)` |
| `Math.random` | тот же seeded PRNG; свойство `writable: false, configurable: false` |
| `Date` | детерминированная замена: `Date.now()` = `now`, `new Date()` = `now`, `Date()` = фиксированная UTC-строка, локальные getters/setters работают как UTC, `getTimezoneOffset() === 0`, `new Date(y, m, d, ...)` интерпретируется как UTC |

`options.now`: число epoch ms, ISO-строка или `Date`; значение вне диапазона Date
отклоняется (`invalid_options`). `options.randomSeed`: конечное число (`>>> 0`) или строка
(FNV-1a); по умолчанию `0`. Одинаковые `source`, `context`, `now`, `randomSeed` дают
одинаковый результат на любой машине и в любом часовом поясе. `Date.parse` для ISO-строк
без зоны трактует их как UTC.

### Опции и лимиты

```ts
interface SandboxOptions extends Partial<SandboxLimits> {
  now?: number | string | Date;
  randomSeed?: number | string;
  signal?: AbortSignal;
}

interface SandboxLimits {
  timeoutMs: number;      // по умолчанию 1000
  memoryBytes: number;    // по умолчанию 32 * 1024 * 1024 (32 MiB)
  maxStackBytes: number;  // по умолчанию 512 * 1024 (512 KiB)
  maxSourceBytes: number; // по умолчанию 64 * 1024 (64 KiB)
  maxInputBytes: number;  // по умолчанию 1024 * 1024 (1 MiB)
  maxOutputBytes: number; // по умолчанию 1024 * 1024 (1 MiB)
}
```

`DEFAULT_SANDBOX_LIMITS` содержит значения по умолчанию. Валидация (`invalid_options`):
`timeoutMs` — конечное число `> 0`; `memoryBytes` — целое `>= 262144`; `maxStackBytes` —
целое `>= 16384`; `maxSourceBytes`, `maxInputBytes`, `maxOutputBytes` — целые `>= 1`.

- `timeoutMs` — общий бюджет на компиляцию, исполнение и сериализацию результата.
  По истечении QuickJS прерывается interrupt-handler'ом (`InternalError: interrupted`),
  наружу отдаётся `timeout`, бесконечные циклы гарантированно останавливаются.
- `signal` проверяется до старта и на точках прерывания QuickJS; при `aborted()` —
  `aborted`. Внутренний `timeoutMs` — основной жёсткий стоп, так как синхронный вызов
  блокирует event loop хоста.
- `memoryBytes` — лимит кучи QuickJS (`out of memory` → `memory_limit`).
- `maxStackBytes` — лимит стека (`stack overflow` → `stack_overflow`).
- `maxSourceBytes` — UTF-8 размер `source`/`expression`.
- `maxInputBytes` — UTF-8 размер сериализованного `context`.
- `maxOutputBytes` — UTF-8 размер сериализованного результата; проверяется в песочнице
  (ранний отсев по длине строки) и на хосте (точный UTF-8 размер).

Ограничение по времени действует на точках опроса прерываний QuickJS (байткод-циклы,
backtracking RegExp, вызовы функций). Очень долгие нативные операции/GC внутри одного
вызова могут задержать фактическое прерывание, но не дают доступ к хосту и ограничены
памятью/стеком.

### Ошибки

```ts
class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  readonly stage: 'options' | 'source' | 'input' | 'compile' | 'runtime' | 'output';
  readonly path?: string;            // путь в контексте для ошибок input
  readonly guestError?: { name: string; message: string; stack?: string };
  readonly details?: Record<string, unknown>;
}
isSandboxError(value): value is SandboxError
SANDBOX_ERROR_CODES // readonly кортеж всех кодов
```

| Код | Стадия | Когда |
|---|---|---|
| `invalid_options` | `options` | некорректные лимиты/`now`/`randomSeed`/`signal` |
| `invalid_source` | `source` | пустой/нестроковый источник |
| `source_too_large` | `source` | превышен `maxSourceBytes` |
| `invalid_input` | `input` | контекст не JSON-объект, цикл, неподдерживаемый тип, глубина > 64 |
| `input_too_large` | `input` | превышен `maxInputBytes` |
| `syntax_error` | `compile` | синтаксическая ошибка в transform/expression |
| `runtime_error` | `runtime` | исключение внутри песочницы (`guestError.name/message/stack`, стек обрезан) |
| `timeout` | `runtime` | истёк `timeoutMs` |
| `aborted` | `runtime` | сработал `signal` |
| `memory_limit` | `runtime` | исчерпан `memoryBytes` |
| `stack_overflow` | `runtime` | исчерпан `maxStackBytes` |
| `invalid_output` | `output` | `undefined`, функция, symbol, bigint, цикл, Promise, ошибка `toJSON`/сериализации |
| `output_too_large` | `output` | превышен `maxOutputBytes` |
| `internal_error` | `runtime` | сбой инициализации/сериализатора/очистки (не должен возникать в норме) |

`message` всегда человекочитаемая; код и стадия машиночитаемы. Для ошибок входа `path`
указывает точное место (`$`, `$.input.items[2]`, `$["foo-bar"]`).

### Безопасность и ограничения песочницы

- Нет `fs`, сети, `process`, `env`, `require`, `import`, `Bun`/`Deno`, `global`,
  `fetch`, `XMLHttpRequest`, `WebAssembly`, `os`, `std`, `print`, `scriptArgs`,
  таймеров и т.п.: этих глобалов в QuickJS изначально нет либо они удалены до запуска
  пользовательского кода.
- Module loader QuickJS не устанавливается: статический `import` — синтаксическая
  ошибка; динамический `import(...)` возвращает инертный Promise (pending jobs не
  исполняются, `executePendingJobs` не вызывается) и не даёт доступа к модулям хоста.
- `eval`, `Function` удалены; `Function.prototype.constructor` и конструкторы
  generator/async-функций заблокированы (`undefined`), поэтому
  `({}).constructor.constructor(...)` не работает.
- Включены только нужные встроенные объекты: `BaseObjects` (Object/Array/String/Number/
  Math/JSON/Error/Reflect/Map/Set и т.п.), `JSON`, `RegExp`, `MapSet`, `StringNormalize`,
  `Date` (детерминированная), `Promise` (нужен QuickJS для корректного освобождения
  async-функций; async-результаты не ожидаются и отклоняются как вывод). `Proxy` и
  `TypedArrays` отключены.
- Контекст передаётся как JSON-строка и парсится внутри песочницы; прототипы хоста не
  затрагиваются (включая ключ `__proto__`), мутации контекста не выходят наружу.
- Каждый вызов использует отдельный runtime/context; утечка состояния между вызовами
  исключена. Все handles освобождаются в `finally`.
- Результат сериализуется внутри песочницы захваченным на этапе setup `JSON.stringify` и
  затем проверяется/парсится на хосте; `JSON.stringify`-политика: `undefined`-свойства
  опускаются, `undefined` в массивах → `null`, top-level `undefined` и Promise отклоняются.

## Пример для executor'а

```ts
import {
  evaluateExpression,
  evaluateTransform,
  SandboxError,
} from './workflow-sandbox/index.ts';

try {
  const result = await evaluateTransform(node.source, {
    input: stepInput,
    steps: stepOutputs,
    item,
    index,
  }, {
    now: run.startedAtMs,
    randomSeed: `${run.id}:${stepPath}:${attempt}`,
    timeoutMs: node.timeoutMs ?? 1000,
  });
  // result — уже JSON-значение
} catch (error) {
  if (error instanceof SandboxError) {
    // error.code / error.stage / error.path / error.guestError
  }
  throw error;
}
```

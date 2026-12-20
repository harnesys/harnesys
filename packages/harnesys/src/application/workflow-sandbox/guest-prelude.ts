export const SANDBOX_PRELUDE = `(function () {
  'use strict';
  return function __sandboxSetup(ctxJson, nowMs, seed, maxOutputBytes) {
    const parseJson = JSON.parse;
    const stringify = JSON.stringify;
    const objectKeys = Object.keys;
    const defineProp = Object.defineProperty;
    const getProto = Object.getPrototypeOf;
    const imul = Math.imul;
    const RealDate = Date;
    const PromiseCtor = Promise;
    const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
    const reserved = new Set([
      'globalThis', 'undefined', 'NaN', 'Infinity', 'eval', 'Function',
      'Object', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt',
      'Math', 'JSON', 'Date', 'RegExp', 'Map', 'Set', 'WeakMap', 'WeakSet',
      'Reflect', 'Iterator', 'Promise', 'Proxy', 'Error', 'TypeError',
      'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError',
      'AggregateError', 'InternalError', 'parseInt', 'parseFloat', 'isNaN',
      'isFinite', 'decodeURI', 'decodeURIComponent', 'encodeURI',
      'encodeURIComponent', 'escape', 'unescape', 'ctx', 'now', 'nowIso',
      'random', 'randomSeed', '__proto__', 'constructor', 'prototype',
      'process', 'Bun', 'Deno', 'require', 'module', 'exports', 'global',
      'fetch', 'WebAssembly', 'os', 'std', 'scriptArgs', 'print', 'console'
    ]);

    function removeGlobal(name) {
      try { delete globalThis[name]; } catch (e) {}
      if (name in globalThis) {
        try {
          defineProp(globalThis, name, { value: undefined, writable: false, configurable: false });
        } catch (e) {}
      }
    }

    // Lock down code-generation constructors and host-like globals before any user code runs.
    const functionProto = Function.prototype;
    try {
      defineProp(functionProto, 'constructor', {
        value: undefined, writable: false, configurable: false
      });
    } catch (e) {}
    const functionProtos = [
      getProto(function () {}),
      getProto(function* () {}),
      getProto(async function () {}),
      getProto(async function* () {})
    ];
    for (const proto of functionProtos) {
      if (proto && proto !== functionProto) {
        try {
          defineProp(proto, 'constructor', {
            value: undefined, writable: false, configurable: false
          });
        } catch (e) {}
      }
    }
    const blockedGlobals = [
      'eval', 'Function', 'process', 'Bun', 'Deno', 'require', 'module',
      'exports', 'global', 'fetch', 'XMLHttpRequest', 'WebAssembly', 'os',
      'std', 'scriptArgs', 'print', 'readFile', 'readline', 'writeFile',
      'loadScript', 'gc', 'navigator', 'setTimeout', 'setInterval',
      'queueMicrotask', 'structuredClone'
    ];
    for (const name of blockedGlobals) {
      removeGlobal(name);
    }

    const data = parseJson(ctxJson);
    for (const key of objectKeys(data)) {
      if (!identifier.test(key) || reserved.has(key)) continue;
      defineProp(globalThis, key, {
        value: data[key], writable: true, enumerable: true, configurable: true
      });
    }
    defineProp(globalThis, 'ctx', {
      value: data, writable: true, enumerable: true, configurable: true
    });

    const randomFn = (function () {
      let state = seed >>> 0;
      return function random() {
        state = (state + 0x6d2b79f5) | 0;
        let t = imul(state ^ (state >>> 15), 1 | state);
        t = (t + imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();
    defineProp(Math, 'random', {
      value: randomFn, writable: false, configurable: false
    });
    defineProp(globalThis, 'random', {
      value: randomFn, writable: false, configurable: false
    });
    defineProp(globalThis, 'now', {
      value: nowMs, writable: false, configurable: false
    });
    defineProp(globalThis, 'nowIso', {
      value: new RealDate(nowMs).toISOString(), writable: false, configurable: false
    });

    function SandboxDate() {
      const args = Array.prototype.slice.call(arguments);
      if (!(this instanceof SandboxDate)) {
        return new RealDate(nowMs).toString();
      }
      if (args.length === 0) {
        return new RealDate(nowMs);
      }
      if (args.length === 1) {
        return new RealDate(args[0]);
      }
      const year = args[0];
      const month = args[1];
      const day = args.length > 2 ? args[2] : 1;
      const hours = args.length > 3 ? args[3] : 0;
      const minutes = args.length > 4 ? args[4] : 0;
      const seconds = args.length > 5 ? args[5] : 0;
      const ms = args.length > 6 ? args[6] : 0;
      return new RealDate(RealDate.UTC(year, month, day, hours, minutes, seconds, ms));
    }
    SandboxDate.prototype = RealDate.prototype;
    defineProp(RealDate.prototype, 'constructor', {
      value: SandboxDate, writable: true, configurable: true
    });
    defineProp(SandboxDate, 'name', { value: 'Date', configurable: true });
    defineProp(SandboxDate, 'now', {
      value: function now() { return nowMs; }, writable: false, configurable: false
    });
    defineProp(SandboxDate, 'UTC', {
      value: RealDate.UTC, writable: false, configurable: false
    });

    const utcGetters = {
      getFullYear: 'getUTCFullYear',
      getMonth: 'getUTCMonth',
      getDate: 'getUTCDate',
      getDay: 'getUTCDay',
      getHours: 'getUTCHours',
      getMinutes: 'getUTCMinutes',
      getSeconds: 'getUTCSeconds',
      getMilliseconds: 'getUTCMilliseconds'
    };
    for (const local of objectKeys(utcGetters)) {
      const utcName = utcGetters[local];
      const utcFn = RealDate.prototype[utcName];
      defineProp(RealDate.prototype, local, {
        value: function () { return utcFn.call(this); }, writable: true, configurable: true
      });
    }
    const utcSetters = {
      setFullYear: 'setUTCFullYear',
      setMonth: 'setUTCMonth',
      setDate: 'setUTCDate',
      setHours: 'setUTCHours',
      setMinutes: 'setUTCMinutes',
      setSeconds: 'setUTCSeconds',
      setMilliseconds: 'setUTCMilliseconds'
    };
    for (const local of objectKeys(utcSetters)) {
      const utcName = utcSetters[local];
      const utcFn = RealDate.prototype[utcName];
      defineProp(RealDate.prototype, local, {
        value: function () { return utcFn.apply(this, arguments); }, writable: true, configurable: true
      });
    }
    defineProp(RealDate.prototype, 'getTimezoneOffset', {
      value: function () { return 0; }, writable: true, configurable: true
    });
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function pad2(n) { return (n < 10 ? '0' : '') + n; }
    function pad4(n) {
      const s = String(n);
      return s.length >= 4 ? s : ('0000' + s).slice(-4);
    }
    function dateText(value) {
      if (!(value instanceof RealDate)) {
        throw new TypeError('this is not a Date object');
      }
      if (Number.isNaN(value.getTime())) return 'Invalid Date';
      return dayNames[value.getUTCDay()] + ' ' + monthNames[value.getUTCMonth()] + ' ' +
        pad2(value.getUTCDate()) + ' ' + pad4(value.getUTCFullYear()) + ' ' +
        pad2(value.getUTCHours()) + ':' + pad2(value.getUTCMinutes()) + ':' +
        pad2(value.getUTCSeconds()) + ' GMT+0000 (Coordinated Universal Time)';
    }
    defineProp(RealDate.prototype, 'toString', {
      value: function () { return dateText(this); }, writable: true, configurable: true
    });
    defineProp(RealDate.prototype, 'toDateString', {
      value: function () {
        const text = dateText(this);
        return text === 'Invalid Date' ? text : text.slice(0, 15);
      },
      writable: true,
      configurable: true
    });
    defineProp(RealDate.prototype, 'toTimeString', {
      value: function () {
        const text = dateText(this);
        return text === 'Invalid Date' ? text : text.slice(16);
      },
      writable: true,
      configurable: true
    });
    defineProp(RealDate.prototype, 'toLocaleString', {
      value: function () { return dateText(this); }, writable: true, configurable: true
    });
    defineProp(RealDate.prototype, 'toLocaleDateString', {
      value: function () {
        const text = dateText(this);
        return text === 'Invalid Date' ? text : text.slice(0, 15);
      },
      writable: true,
      configurable: true
    });
    defineProp(RealDate.prototype, 'toLocaleTimeString', {
      value: function () {
        const text = dateText(this);
        return text === 'Invalid Date' ? text : text.slice(16);
      },
      writable: true,
      configurable: true
    });

    const isoDate = /^(\\d{4})-(\\d{2})-(\\d{2})(?:[T ](\\d{2}):(\\d{2})(?::(\\d{2})(?:\\.(\\d{1,3}))?)?)?$/;
    defineProp(SandboxDate, 'parse', {
      value: function parse(value) {
        const text = String(value).trim();
        const match = isoDate.exec(text);
        if (match) {
          const millis = match[7] ? Number((match[7] + '00').slice(0, 3)) : 0;
          return RealDate.UTC(
            Number(match[1]), Number(match[2]) - 1, Number(match[3]),
            Number(match[4] || 0), Number(match[5] || 0), Number(match[6] || 0), millis
          );
        }
        return RealDate.parse(text);
      },
      writable: false,
      configurable: false
    });
    defineProp(globalThis, 'Date', {
      value: SandboxDate, writable: true, enumerable: false, configurable: true
    });

    function serialize(value) {
      if (value === undefined) {
        throw new Error('sandbox output is undefined; transform must return a JSON value');
      }
      if (value instanceof PromiseCtor) {
        throw new Error('sandbox output is a Promise; transforms must return JSON synchronously');
      }
      const text = stringify(value);
      if (typeof text !== 'string') {
        throw new Error('sandbox output is not JSON-serializable (' + typeof value + ')');
      }
      if (text.length > maxOutputBytes) {
        throw new Error('__SANDBOX_OUTPUT_TOO_LARGE__:' + text.length);
      }
      return text;
    }

    return { ctx: data, serialize: serialize };
  };
})()`;

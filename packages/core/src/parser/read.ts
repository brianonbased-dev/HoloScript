/**
 * Reads HoloScript source and nothing more (`@holoscript/core/parser/read`). The full parser door
 * also brings package imports, and with them `@holoscript/platform`.
 */
export { parseHolo, parseHoloPartial } from './HoloCompositionParser';
export { parse } from './HoloScriptPlusParser';

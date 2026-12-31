/**
 * Indonesian numeric formatting ('.' thousands, ',' decimal) and safe arithmetic expression evaluator.
 */

export function normalizeNumericToken(token: string): string {
  const s = token.trim();
  if (!s) return s;

  const hasComma = s.includes(',');
  const dotParts = s.split('.');

  if (hasComma) {
    // Indonesian style with decimal comma: dots are thousands separators
    return s.replace(/\./g, '').replace(',', '.');
  }
  if (dotParts.length > 2) {
    // Multiple dots: definitely thousands separators (e.g. 1.000.000)
    return s.replace(/\./g, '');
  }
  if (dotParts.length === 2) {
    const [intPart, decPart] = dotParts;
    // Treat single dot followed by exactly 3 digits (with non-zero int part) as Indonesian thousands separator
    if (intPart !== '' && intPart !== '0' && intPart !== '-0' && decPart.length === 3) {
      return `${intPart}${decPart}`;
    }
    return s;
  }
  return s;
}

export function normalizeNumericExpression(raw: string): string {
  const replaced = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[xX]/g, '*')
    .replace(/\s+/g, '');

  // Replace every numeric token (digits, dots, commas) with normalized JS decimal representation
  return replaced.replace(/[\d.,]+/g, (tok) => normalizeNumericToken(tok));
}

export function hasMathOperator(raw: string): boolean {
  const cleaned = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[xX]/g, '*')
    .trim();
  if (!cleaned) return false;
  if (/[+*/()]/.test(cleaned)) return true;
  // Binary minus (appears after a digit, closing paren, comma, or dot)
  if (/[\d).,]-/.test(cleaned)) return true;
  return false;
}

/**
 * Safe recursive-descent math parser (no eval / Function).
 * Supports +, -, *, /, parentheses (), and unary + / -.
 */
export function evaluateNumericExpression(raw: string): number | null {
  const expr = normalizeNumericExpression(raw);
  if (!expr) return null;
  if (!/^[\d.+\-*/()]+$/.test(expr)) return null;

  let pos = 0;

  const parseExpression = (): number => {
    let left = parseTerm();
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
      const op = expr[pos++];
      const right = parseFactor();
      if (op === '*') {
        left *= right;
      } else {
        if (right === 0) throw new Error('div0');
        left /= right;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    if (pos < expr.length && expr[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (pos < expr.length && expr[pos] === '-') {
      pos++;
      return -parseFactor();
    }
    if (pos < expr.length && expr[pos] === '(') {
      pos++;
      const val = parseExpression();
      if (pos >= expr.length || expr[pos] !== ')') throw new Error('paren');
      pos++;
      return val;
    }
    return parseNumber();
  };

  const parseNumber = (): number => {
    const start = pos;
    let seenDot = false;
    while (pos < expr.length) {
      const ch = expr[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !seenDot) {
        seenDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (pos === start) throw new Error('num');
    const slice = expr.slice(start, pos);
    const num = Number(slice);
    if (!Number.isFinite(num)) throw new Error('nan');
    return num;
  };

  try {
    const result = parseExpression();
    if (pos !== expr.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

export function roundToMaxDecimals(value: number, maxDecimals: number): number {
  if (!Number.isFinite(value)) return 0;
  if (maxDecimals <= 0) return Math.round(value);
  const factor = 10 ** maxDecimals;
  return Math.round(value * factor) / factor;
}

export function formatIdNumber(
  value: number | string | null | undefined,
  maxDecimals = 3
): string {
  if (value === null || value === undefined || value === '') return '';
  const num =
    typeof value === 'number' ? value : evaluateNumericExpression(String(value));
  if (num === null || !Number.isFinite(num)) return '';
  const rounded = roundToMaxDecimals(num, maxDecimals);
  const isNeg = rounded < 0;
  const abs = Math.abs(rounded);
  const [intRaw, decRaw] = String(abs).split('.');
  const formattedInt = intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (!decRaw || maxDecimals <= 0) return `${isNeg ? '-' : ''}${formattedInt}`;
  return `${isNeg ? '-' : ''}${formattedInt},${decRaw.slice(0, maxDecimals)}`;
}

/**
 * Formats plain Indonesian number input live (inserting '.' thousands separators)
 * while preserving trailing decimal comma and digits up to maxDecimals.
 */
export function formatLiveIdInput(
  raw: string,
  allowDecimal: boolean,
  maxDecimals = 3
): string {
  const cleaned = raw.replace(/[^\d.,-]/g, '');
  if (!cleaned) return '';

  const isNeg = cleaned.startsWith('-');
  const unsigned = cleaned.replace(/-/g, '');
  const hasComma = unsigned.includes(',');

  let intPart = '';
  let decPart = '';
  let keepComma = false;

  if (allowDecimal && hasComma) {
    const idx = unsigned.indexOf(',');
    intPart = unsigned.slice(0, idx).replace(/\./g, '');
    decPart = unsigned.slice(idx + 1).replace(/[.,]/g, '').slice(0, maxDecimals);
    keepComma = true;
  } else {
    intPart = unsigned.replace(/[.,]/g, '');
  }

  // Strip leading zeros except when value is "0"
  intPart = intPart.replace(/^0+(?=\d)/, '');
  if (!intPart && keepComma) intPart = '0';

  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const prefix = isNeg ? '-' : '';
  return keepComma ? `${prefix}${formattedInt},${decPart}` : `${prefix}${formattedInt}`;
}

/**
 * Formats any plain numeric string inside an expression nicely for display in calculator.
 */
export function formatExpressionForDisplay(expr: string): string {
  return expr
    .replace(/\*/g, ' × ')
    .replace(/\//g, ' ÷ ')
    .replace(/\+/g, ' + ')
    .replace(/(?<=[\d),])-/g, ' - ');
}

export function clampNumber(value: number, min?: number, max?: number): number {
  let out = value;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

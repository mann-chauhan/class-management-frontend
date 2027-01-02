export interface MoneyInputParseResult {
  value: number | null;
  error: string;
}

/** Parse a non-negative decimal value without rounding or coercing user input. */
export function parseDecimalInput(raw: string, label: string): MoneyInputParseResult {
  const value = raw.trim();
  if (!value) {
    return { value: null, error: `${label} is required.` };
  }
  if (value.startsWith('-')) {
    return { value: null, error: `${label} cannot be negative.` };
  }
  if (/^\d+\.\d{3,}$/.test(value)) {
    return { value: null, error: `${label} can have at most two decimal places.` };
  }
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(value)) {
    return { value: null, error: `Enter a valid ${label.toLowerCase()} using rupees and up to two paise digits.` };
  }

  const [rupeesText, paiseText = ''] = value.split('.');
  const rupees = Number(rupeesText || '0');
  const paise = Number(paiseText.padEnd(2, '0') || '0');
  const cents = rupees * 100 + paise;
  if (!Number.isSafeInteger(rupees) || !Number.isSafeInteger(cents)) {
    return { value: null, error: `${label} is too large.` };
  }

  return { value: cents / 100, error: '' };
}

/** Parse a rupee/paise value without rounding user input. */
export function parseMoneyInput(raw: string, label: string): MoneyInputParseResult {
  return parseDecimalInput(raw, label);
}

/** Format a backend money value for a text input that accepts two decimal places. */
export function formatMoneyInput(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return (Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2);
}

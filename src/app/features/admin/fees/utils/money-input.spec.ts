import { formatMoneyInput, parseDecimalInput, parseMoneyInput } from './money-input';

describe('money input parsing', () => {
  it('parses rupees and paise without rounding', () => {
    expect(parseMoneyInput('1250.05', 'Payment amount')).toEqual({ value: 1250.05, error: '' });
    expect(parseMoneyInput('.5', 'Payment amount')).toEqual({ value: 0.5, error: '' });
    expect(parseMoneyInput('0', 'Payment amount')).toEqual({ value: 0, error: '' });
  });

  it('keeps an empty input distinct from a valid numeric zero', () => {
    expect(parseMoneyInput('', 'Payment amount')).toEqual({
      value: null,
      error: 'Payment amount is required.'
    });
    expect(parseMoneyInput('0', 'Payment amount').value).toBe(0);
  });

  it('rejects negative values, invalid characters, excessive precision and unsafe amounts', () => {
    expect(parseMoneyInput('-1', 'Payment amount').error).toContain('cannot be negative');
    expect(parseMoneyInput('12x', 'Payment amount').error).toContain('valid');
    expect(parseMoneyInput('1.001', 'Payment amount').error).toContain('two decimal places');
    expect(parseMoneyInput('999999999999999999999', 'Payment amount').error).toContain('too large');
  });

  it('parses percentage decimals and formats backend amounts to two paise digits', () => {
    expect(parseDecimalInput('12.5', 'Discount').value).toBe(12.5);
    expect(formatMoneyInput(1250)).toBe('1250.00');
    expect(formatMoneyInput(null)).toBe('');
  });
});

import { describe, expect, it } from 'vitest';
import { parseCsvRecords, recordsToCsv, toCsv } from '../src/core/common/csv';

describe('spreadsheet-safe CSV', () => {
  it('starts with a UTF-8 BOM and survives a parse round trip with Vietnamese text', () => {
    const csv = toCsv([['name', 'note'], ['Nguyễn Văn Á', 'Rất tốt, giao nhanh']]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(parseCsvRecords(csv)).toEqual([{ name: 'Nguyễn Văn Á', note: 'Rất tốt, giao nhanh' }]);
  });

  it('exports digits-only id/phone as text cells, ISO timestamps, and quotes formula-looking strings', () => {
    const csv = recordsToCsv(
      ['product_id', 'phone', 'content', 'rating', 'created_at'],
      [{ product_id: '1000000000000000001', phone: '0901234567', content: '=HYPERLINK("http://x")', rating: -1, created_at: Date.UTC(2026, 10, 26, 3, 4, 5) }],
      { textColumns: ['product_id', 'phone'], timestampColumns: ['created_at'] },
    );
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[1]).toBe(
      '"=""1000000000000000001""","=""0901234567""","\'=HYPERLINK(""http://x"")",-1,2026-11-26T03:04:05.000Z',
    );
  });

  it('decodes its own export back to the original values', () => {
    const original = {
      product_id: '1000000000000000001',
      phone: '0901234567',
      content: '+84 gọi lại\n"ok"',
      created_at: 1_780_000_000_000,
    };
    const csv = recordsToCsv(['product_id', 'phone', 'content', 'created_at'], [original], {
      textColumns: ['product_id', 'phone'],
      timestampColumns: ['created_at'],
    });
    const [parsed] = parseCsvRecords(csv);
    expect(parsed.product_id).toBe(original.product_id);
    expect(parsed.phone).toBe(original.phone);
    expect(parsed.content).toBe('+84 gọi lại\n"ok"');
    expect(Date.parse(parsed.created_at)).toBe(original.created_at);
  });

  it('keeps non-digit ids and blank timestamps untouched', () => {
    const csv = recordsToCsv(['review_id', 'created_at'], [{ review_id: 'abc-123', created_at: '' }], {
      textColumns: ['review_id'],
      timestampColumns: ['created_at'],
    });
    expect(csv.replace(/^\uFEFF/, '')).toBe('review_id,created_at\r\nabc-123,\r\n');
  });
});

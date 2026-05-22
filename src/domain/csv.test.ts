import { describe, expect, it } from 'vitest';
import { parseCsv, safeCsvCell } from './csv';

const HEADER =
  'client_id,branch,onboarding_date,client_name,client_type,country_of_tax_residence,annual_income,source_of_funds,pep_status,sanctions_screening_match,adverse_media_flag,risk_classification,kyc_status,id_verification_date,relationship_manager,documentation_complete';

const GOOD_ROW =
  'CLT-001,Mayfair,2024-11-04,Sarah Williams,INDIVIDUAL,Netherlands,78000,Business Income,FALSE,FALSE,FALSE,LOW,APPROVED,2024-10-14,R. Patel,TRUE';

describe('parseCsv()', () => {
  it('parses a well-formed row', () => {
    const { ok, errors } = parseCsv(`${HEADER}\n${GOOD_ROW}\n`);
    expect(errors).toEqual([]);
    expect(ok).toHaveLength(1);
    expect(ok[0].client_id).toBe('CLT-001');
    expect(ok[0].pep_status).toBe(false);
    expect(ok[0].documentation_complete).toBe(true);
    expect(ok[0].annual_income).toBe(78000);
  });

  it('handles blank id_verification_date as null', () => {
    const row = GOOD_ROW.replace('2024-10-14', '');
    const { ok } = parseCsv(`${HEADER}\n${row}\n`);
    expect(ok[0].id_verification_date).toBeNull();
  });

  it('rejects rows that fail schema validation but keeps the rest', () => {
    const bad = GOOD_ROW.replace('INDIVIDUAL', 'PERSON'); // invalid enum
    const text = `${HEADER}\n${GOOD_ROW}\n${bad}\n`;
    const { ok, errors } = parseCsv(text);
    expect(ok).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0].rowIndex).toBe(3);
  });

  it('skips empty lines', () => {
    const { ok } = parseCsv(`${HEADER}\n\n${GOOD_ROW}\n\n`);
    expect(ok).toHaveLength(1);
  });
});

describe('safeCsvCell()', () => {
  it('prefixes formula-injection-prone cells with a single quote', () => {
    expect(safeCsvCell('=SUM(A1:A2)')).toMatch(/^'=SUM/);
    expect(safeCsvCell('+1234')).toMatch(/^'\+/);
    expect(safeCsvCell('-cmd|/c calc')).toMatch(/^'-cmd/);
    expect(safeCsvCell('@hi')).toMatch(/^'@/);
  });

  it('quotes cells containing commas, quotes, or newlines', () => {
    expect(safeCsvCell('a,b')).toBe('"a,b"');
    expect(safeCsvCell('she said "hi"')).toBe('"she said ""hi"""');
  });

  it('passes safe cells through unchanged', () => {
    expect(safeCsvCell('CLT-001')).toBe('CLT-001');
    expect(safeCsvCell(true)).toBe('TRUE');
    expect(safeCsvCell(false)).toBe('FALSE');
    expect(safeCsvCell(null)).toBe('');
  });
});

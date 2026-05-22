import { describe, expect, it } from 'vitest';
import { evaluateRecord } from './completeness';
import type { ClientRecord, RulesConfig } from './types';

const RULES: RulesConfig = {
  version: 'test',
  high: {
    booleanFlags: ['pep_status', 'sanctions_screening_match', 'adverse_media_flag'],
    countries: ['Russia', 'Belarus', 'Venezuela'],
  },
  medium: {
    clientTypes: ['ENTITY'],
    countries: ['UAE', 'China'],
    incomeThreshold: 500000,
    sourcesOfFunds: ['Inheritance', 'Gift', 'Other'],
  },
};

const baseRecord: ClientRecord = {
  client_id: 'CLT-T01',
  branch: 'Mayfair',
  onboarding_date: '2024-01-01',
  client_name: 'Test Client',
  client_type: 'INDIVIDUAL',
  country_of_tax_residence: 'Netherlands',
  annual_income: 100_000,
  source_of_funds: 'Employment',
  pep_status: false,
  sanctions_screening_match: false,
  adverse_media_flag: false,
  risk_classification: 'LOW',
  kyc_status: 'APPROVED',
  id_verification_date: '2024-01-02',
  relationship_manager: 'R. Patel',
  documentation_complete: true,
};

describe('evaluateRecord()', () => {
  it('clean record has no discrepancy and no incomplete', () => {
    const f = evaluateRecord(baseRecord, RULES);
    expect(f.discrepancy).toBe(false);
    expect(f.incomplete).toEqual([]);
  });

  it('flags a discrepancy when stored tier disagrees with computed', () => {
    // PEP true but stored as LOW (this is the CLT-005 / CLT-017 scenario from the CSV)
    const f = evaluateRecord(
      { ...baseRecord, pep_status: true, risk_classification: 'LOW' },
      RULES,
    );
    expect(f.computed.tier).toBe('HIGH');
    expect(f.storedTier).toBe('LOW');
    expect(f.discrepancy).toBe(true);
  });

  it('does not flag a discrepancy when stored is blank', () => {
    const f = evaluateRecord({ ...baseRecord, risk_classification: '' }, RULES);
    expect(f.discrepancy).toBe(false);
    // but the missing-classification is reported as an incomplete finding
    expect(f.incomplete.find((i) => i.field === 'risk_classification')).toBeDefined();
  });

  it('flags missing relationship manager as a non-attributable record', () => {
    const f = evaluateRecord({ ...baseRecord, relationship_manager: '' }, RULES);
    expect(f.incomplete.find((i) => i.field === 'relationship_manager')).toBeDefined();
  });

  it('flags APPROVED without ID verification date', () => {
    const f = evaluateRecord(
      { ...baseRecord, kyc_status: 'APPROVED', id_verification_date: null },
      RULES,
    );
    expect(f.incomplete.find((i) => i.field === 'id_verification_date')).toBeDefined();
  });

  it('flags HIGH-risk client that has been APPROVED without EDD', () => {
    const f = evaluateRecord(
      {
        ...baseRecord,
        country_of_tax_residence: 'Venezuela',
        kyc_status: 'APPROVED',
        risk_classification: 'HIGH',
      },
      RULES,
    );
    expect(f.computed.tier).toBe('HIGH');
    expect(f.incomplete.find((i) => i.field === 'kyc_status')).toBeDefined();
  });
});

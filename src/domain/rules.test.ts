import { describe, expect, it } from 'vitest';
import { classify } from './rules';
import type { RulesConfig } from './types';

const RULES: RulesConfig = {
  version: 'test',
  high: {
    booleanFlags: ['pep_status', 'sanctions_screening_match', 'adverse_media_flag'],
    countries: ['Russia', 'Belarus', 'Venezuela'],
  },
  medium: {
    clientTypes: ['ENTITY'],
    countries: ['Brazil', 'Turkey', 'South Africa', 'Mexico', 'UAE', 'China'],
    incomeThreshold: 500000,
    sourcesOfFunds: ['Inheritance', 'Gift', 'Other'],
  },
};

const baseline = {
  pep_status: false,
  sanctions_screening_match: false,
  adverse_media_flag: false,
  country_of_tax_residence: 'Netherlands',
  client_type: 'INDIVIDUAL' as const,
  annual_income: 100_000,
  source_of_funds: 'Employment',
};

describe('classify()', () => {
  describe('LOW', () => {
    it('classifies a baseline individual as LOW', () => {
      const r = classify(baseline, RULES);
      expect(r.tier).toBe('LOW');
      expect(r.reasons).toContain('No high-risk or medium-risk triggers');
      expect(r.rulesVersion).toBe('test');
    });
  });

  describe('HIGH triggers', () => {
    it('PEP forces HIGH regardless of everything else', () => {
      expect(classify({ ...baseline, pep_status: true }, RULES).tier).toBe('HIGH');
    });
    it('sanctions match forces HIGH', () => {
      expect(classify({ ...baseline, sanctions_screening_match: true }, RULES).tier).toBe(
        'HIGH',
      );
    });
    it('adverse media forces HIGH', () => {
      expect(classify({ ...baseline, adverse_media_flag: true }, RULES).tier).toBe('HIGH');
    });
    it.each(['Russia', 'Belarus', 'Venezuela'])(
      'high-risk jurisdiction %s forces HIGH',
      (country) => {
        const r = classify({ ...baseline, country_of_tax_residence: country }, RULES);
        expect(r.tier).toBe('HIGH');
        expect(r.reasons.join(' ')).toContain(country);
      },
    );
    it('accumulates multiple HIGH reasons', () => {
      const r = classify(
        {
          ...baseline,
          pep_status: true,
          sanctions_screening_match: true,
          country_of_tax_residence: 'Russia',
        },
        RULES,
      );
      expect(r.tier).toBe('HIGH');
      expect(r.reasons.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('MEDIUM triggers', () => {
    it('ENTITY → MEDIUM', () => {
      expect(classify({ ...baseline, client_type: 'ENTITY' }, RULES).tier).toBe('MEDIUM');
    });
    it.each(['Brazil', 'Turkey', 'South Africa', 'Mexico', 'UAE', 'China'])(
      'medium-risk jurisdiction %s → MEDIUM',
      (country) => {
        expect(
          classify({ ...baseline, country_of_tax_residence: country }, RULES).tier,
        ).toBe('MEDIUM');
      },
    );
    it('income > threshold + risky source → MEDIUM', () => {
      expect(
        classify(
          { ...baseline, annual_income: 600_000, source_of_funds: 'Gift' },
          RULES,
        ).tier,
      ).toBe('MEDIUM');
    });
    it('income > threshold alone does NOT push to MEDIUM (source must also match)', () => {
      expect(
        classify(
          { ...baseline, annual_income: 600_000, source_of_funds: 'Employment' },
          RULES,
        ).tier,
      ).toBe('LOW');
    });
    it('risky source alone does NOT push to MEDIUM (income must also exceed threshold)', () => {
      expect(
        classify(
          { ...baseline, annual_income: 100_000, source_of_funds: 'Inheritance' },
          RULES,
        ).tier,
      ).toBe('LOW');
    });
    it('income exactly equal to threshold does NOT push to MEDIUM (strictly greater)', () => {
      expect(
        classify(
          { ...baseline, annual_income: 500_000, source_of_funds: 'Gift' },
          RULES,
        ).tier,
      ).toBe('LOW');
    });
  });

  describe('precedence', () => {
    it('HIGH wins over MEDIUM signals', () => {
      // ENTITY + UAE + high income/risky source AND a PEP flag
      const r = classify(
        {
          ...baseline,
          client_type: 'ENTITY',
          country_of_tax_residence: 'UAE',
          annual_income: 600_000,
          source_of_funds: 'Gift',
          pep_status: true,
        },
        RULES,
      );
      expect(r.tier).toBe('HIGH');
      // The HIGH branch returns ONLY high reasons, not the medium ones
      expect(r.reasons.join(' ')).not.toContain('Client type: ENTITY');
    });
  });

  describe('determinism', () => {
    it('is a pure function — same input → same output', () => {
      const a = classify(baseline, RULES);
      const b = classify(baseline, RULES);
      expect(a).toEqual(b);
    });
    it('does not mutate its inputs', () => {
      const snapshot = JSON.parse(JSON.stringify(baseline));
      classify(baseline, RULES);
      expect(baseline).toEqual(snapshot);
    });
  });
});

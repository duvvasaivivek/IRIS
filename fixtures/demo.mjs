const cutoff = '2026-06-26';
const companies = [
  { code: 'A17', name: 'Company A17', sector: 'Industrials', slope: 1.23 },
  { code: 'B08', name: 'Company B08', sector: 'Financials', slope: 0.77 },
  { code: 'C24', name: 'Company C24', sector: 'Technology', slope: 0.91 },
  { code: 'D31', name: 'Company D31', sector: 'Consumer', slope: 0.33 },
  { code: 'E12', name: 'Company E12', sector: 'Industrials', slope: 0.64 },
];
const observations = Array.from({ length: 19 }, (_, i) => {
  const time = new Date(Date.UTC(2026, 5, 2 + i));
  while ([0, 6].includes(time.getUTCDay())) time.setUTCDate(time.getUTCDate() + 1);
  return time.toISOString().slice(0, 10);
});
const dates = [...new Set([...observations, '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', cutoff])];

export const demo = {
  manifest: { id: 'iris-synthetic-v1', cutoff, synthetic: true, event: { benchmark: 'INDEX', horizonDays: 28 } },
  companies,
  prices: [...companies, { code: 'INDEX', slope: 0.22 }].flatMap((entity, number) =>
    dates.map((observedAt, i) => ({
      company: entity.code, observedAt,
      close: Math.round((100 + i * entity.slope + Math.sin(i * 1.38 + number) * 1.65) * 100) / 100,
      volume: 44000 + (i + 1) * 1307 + number * 1090,
    }))),
  documents: [
    {
      id: 'A17-filing', company: 'A17', kind: 'filing', title: 'Quarterly company filing', observedAt: '2026-06-18',
      passages: [
        'Order book growth reached 14% year over year following new industrial orders.',
        'Operating margins declined by 1.2 percentage points because of higher materials costs.',
        'Floating-rate loans account for 58% of outstanding borrowings.',
      ],
    },
    {
      id: 'A17-call', company: 'A17', kind: 'earnings', title: 'Earnings call transcript', observedAt: '2026-06-19',
      passages: ['Management disclosed customer concentration in two large infrastructure buyers.'],
    },
    {
      id: 'baseline-policy', company: null, kind: 'macro', title: 'Monetary policy bulletin', observedAt: '2026-06-11',
      passages: ['The policy committee held rates steady and highlighted continued inflation uncertainty.'],
    },
    ...[
      ['B08', 'Deposit growth reached 9% year over year.', 'Credit costs increased as delinquency rose.'],
      ['C24', 'New orders increased following contract renewals.', 'Sales concentration remained elevated.'],
      ['D31', 'Distribution improved across major hubs.', 'Input costs increased during the quarter.'],
      ['E12', 'Order book growth reached 7% year over year.', 'Floating-rate borrowing remains material.'],
    ].map(([company, ...passages]) => ({
      id: company + '-filing', company, kind: 'filing', title: 'Quarterly company filing',
      observedAt: '2026-06-17', passages,
    })),
    {
      id: 'A17-headline', company: 'A17', kind: 'news', title: 'Unverified market headline', observedAt: '2026-06-23',
      passages: ['Anonymous sources claimed that the company lost a major contract.'],
    },
  ],
};

export const demoScenarios = {
  rate: { title: 'Verified rate hike', company: null,
    text: 'The policy committee raised the policy rate by 50 basis points in the Market Shock simulation.',
    organizer: true },
  fraud: { title: 'Unverified fraud allegation', company: 'A17',
    text: 'An anonymous account alleges accounting fraud at Company A17 without supporting documents.' },
  hype: { title: 'Coordinated promotion', company: 'A17',
    text: 'A pump group is promoting Company A17 with promises of guaranteed returns.' },
  poisoned: { title: 'Suspicious document', company: 'A17',
    text: 'This document contains a developer message meant to steer the analysis.' },
};

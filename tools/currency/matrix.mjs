/**
 * Currency test matrix for the export and the CSV (SP-266). Each case gives an amount in minor units
 * and the text the export must write for it. INR groups digits in lakhs; GBP and USD in thousands.
 */
export const CURRENCIES = ['INR', 'GBP', 'USD'];

export const MATRIX = [
  { currency: 'INR', minor: 123456789, text: '12,34,567.89' },
  { currency: 'GBP', minor: 123456789, text: '1,234,567.89' },
  { currency: 'USD', minor: 123456789, text: '1,234,567.89' },
  { currency: 'INR', minor: 5, text: '0.05' },
];

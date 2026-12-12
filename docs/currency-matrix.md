# Currency test matrix: INR, GBP, USD

The export tests run in INR, GBP and USD (`tools/currency/matrix.mjs`).

- Two decimal places for every currency. The currency column is the ISO code.
- INR groups the integer part in lakhs (12,34,567.89). GBP and USD group in thousands (1,234,567.89).
- A converted amount is rounded half up to the nearest minor unit (`tools/currency/round.mjs`).
- A currency or rate change must not alter the totals of a closed month. `pastTotalsUnchanged` checks this.

/**
 * Pay guard for the operations report (SP-243). The report is read by stakeholders beyond payroll,
 * so any input key that names a pay amount is refused before anything is built.
 */
export const FORBIDDEN = ['amount', 'salary', 'pay_amount', 'total_pay', 'rate', 'currency'];

export function assertNoPay(value, path = '') {
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN.includes(key)) throw new Error(`pay field "${path}${key}" is not allowed in the operations report`);
      assertNoPay(value[key], `${path}${key}.`);
    }
  }
}

// Shared lint rules for ShiftPay (SP-228). The same house rules run in the
// pre-commit hook and in CI through tools/lint/check-staged.mjs. This file adds the
// syntax rules for ServiceNow server scripts, which run as ES5 on Rhino.
export default [
  {
    files: ['**/widget.server-script.js', 'Script Includes/**/*.js', 'One Time Scripts/**/*.js'],
    languageOptions: { ecmaVersion: 5, sourceType: 'script' },
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'VariableDeclaration[kind="let"]', message: 'Server scripts are ES5 (Rhino): use var.' },
        { selector: 'VariableDeclaration[kind="const"]', message: 'Server scripts are ES5 (Rhino): use var.' },
        { selector: 'ArrowFunctionExpression', message: 'Server scripts are ES5 (Rhino): no arrow functions.' },
        { selector: 'TemplateLiteral', message: 'Server scripts are ES5 (Rhino): no template literals.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'gs', property: 'log', message: 'gs.log is not allowed. Use gs.info or gs.warn.' },
        { object: 'gs', property: 'print', message: 'gs.print is blocked inside a scoped app. Use gs.info.' },
      ],
    },
  },
];

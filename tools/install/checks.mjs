/**
 * Post-install checks (SP-245). Each check reads a snapshot of the new instance and, when it fails,
 * says how to fix it. Run after install and before anyone uses the instance.
 */
const has = v => v !== undefined && v !== null && v !== '';

export const CHECKS = [
  {
    id: 'active_shift_types_with_rates',
    hint: 'Activate at least one shift type and give it a rate in the shift type catalogue.',
    test: s => (s.shiftTypes || []).some(t => t.active && t.rate > 0),
  },
  {
    id: 'holiday_calendar',
    hint: 'Load this year\'s holiday calendar (deploy/holidays) before go-live.',
    test: s => s.holidayRows > 0,
  },
  {
    id: 'export_target',
    hint: 'Choose an export target in the export settings: file transfer or HR Case.',
    test: s => ['file_transfer', 'hr_case'].includes(s.exportTarget),
  },
  {
    id: 'assignment_group',
    hint: 'Set the assignment group the export tasks are routed to.',
    test: s => has(s.assignmentGroup),
  },
  {
    id: 'hrsd_for_hr_case',
    hint: 'HR Case needs the HR Service Delivery plugin (HRSD) installed.',
    test: s => s.exportTarget !== 'hr_case' || s.hrsdPresent === true,
  },
  {
    id: 'managers_set',
    hint: 'Set a manager on every active user, so approvals have someone to go to.',
    test: s => (s.users || []).filter(u => u.active !== false).every(u => has(u.manager)),
  },
  {
    id: 'export_settings',
    hint: 'Fill in the export file name pattern and delimiter in the export settings.',
    test: s => has((s.exportSettings || {}).file_name_pattern) && has((s.exportSettings || {}).delimiter),
  },
];

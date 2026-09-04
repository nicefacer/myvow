/**
 * The version milestones, referencing divisions by id.
 *
 * Titles are not duplicated here -- they are resolved from the registry, so
 * renaming a division cannot leave the roadmap page disagreeing with the code.
 */
export const MILESTONES = [
  { version: '1.0', name: 'Launch', divisionIds: ['marriage_family'] },
  {
    version: '2.0',
    name: 'Milestone 1',
    divisionIds: ['youth_mental_health', 'school_counseling', 'sports_performance'],
  },
  {
    version: '3.0',
    name: 'Milestone 2',
    divisionIds: ['grief_crisis_trauma', 'addiction_recovery', 'military_counseling'],
  },
  {
    version: '4.0',
    name: 'Milestone 3',
    divisionIds: ['biblical_counseling', 'christian_psychology', 'perinatal_support'],
  },
  {
    version: '5.0',
    name: 'Final',
    divisionIds: ['multicultural_localization', 'ethics_advocacy'],
  },
] as const

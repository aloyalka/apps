// Starting rule sets. Admins can load one and change any number in Settings.
// Dream11 T20 values checked against dream11.com in Dec 2026. ODI and Test are
// close approximations: check them before a tournament in those formats.

const t20Batting = {
  perRun: 1, perFour: 4, perSix: 6,
  runMilestones: [{ at: 25, pts: 4 }, { at: 50, pts: 8 }, { at: 75, pts: 12 }, { at: 100, pts: 16 }],
  runMilestoneMode: 'highest',
  duck: { pts: -2, roles: ['bat', 'wk', 'ar'] },
  strikeRate: {
    minBalls: 10, excludeRoles: ['bowl'],
    bands: [
      { min: 170.01, max: null, pts: 6 }, { min: 150.01, max: 170, pts: 4 }, { min: 130, max: 150, pts: 2 },
      { min: 60, max: 70, pts: -2 }, { min: 50, max: 59.99, pts: -4 }, { min: null, max: 49.99, pts: -6 },
    ],
  },
};

export const PRESETS = {
  dream11_t20: {
    label: 'Dream11 T20',
    rules: {
      playingXI: 4, substitute: 4,
      ...t20Batting,
      perWicket: 30, lbwBowledBonus: 8,
      wicketMilestones: [{ at: 3, pts: 4 }, { at: 4, pts: 8 }, { at: 5, pts: 12 }], wicketMilestoneMode: 'highest',
      perDot: 1, perMaiden: 12,
      economy: {
        minOvers: 2,
        bands: [
          { min: null, max: 4.99, pts: 6 }, { min: 5, max: 5.99, pts: 4 }, { min: 6, max: 7, pts: 2 },
          { min: 10, max: 11, pts: -2 }, { min: 11.01, max: 12, pts: -4 }, { min: 12.01, max: null, pts: -6 },
        ],
      },
      perCatch: 8, catchMilestones: [{ at: 3, pts: 4 }],
      perStumping: 12, runOutDirect: 12, runOutIndirect: 6,
    },
  },
  dream11_odi: {
    label: 'Dream11 ODI (approx.)',
    rules: {
      playingXI: 4, substitute: 4,
      perRun: 1, perFour: 4, perSix: 6,
      runMilestones: [{ at: 25, pts: 4 }, { at: 50, pts: 8 }, { at: 75, pts: 12 }, { at: 100, pts: 16 }, { at: 125, pts: 20 }, { at: 150, pts: 24 }],
      runMilestoneMode: 'highest',
      duck: { pts: -3, roles: ['bat', 'wk', 'ar'] },
      strikeRate: {
        minBalls: 20, excludeRoles: ['bowl'],
        bands: [
          { min: 140.01, max: null, pts: 6 }, { min: 120.01, max: 140, pts: 4 }, { min: 100, max: 120, pts: 2 },
          { min: 40, max: 50, pts: -2 }, { min: 30, max: 39.99, pts: -4 }, { min: null, max: 29.99, pts: -6 },
        ],
      },
      perWicket: 30, lbwBowledBonus: 8,
      wicketMilestones: [{ at: 4, pts: 4 }, { at: 5, pts: 8 }, { at: 6, pts: 12 }], wicketMilestoneMode: 'highest',
      perDot: 0.33, perMaiden: 4,
      economy: {
        minOvers: 5,
        bands: [
          { min: null, max: 2.49, pts: 6 }, { min: 2.5, max: 3.49, pts: 4 }, { min: 3.5, max: 4.5, pts: 2 },
          { min: 7, max: 8, pts: -2 }, { min: 8.01, max: 9, pts: -4 }, { min: 9.01, max: null, pts: -6 },
        ],
      },
      perCatch: 8, catchMilestones: [{ at: 3, pts: 4 }],
      perStumping: 12, runOutDirect: 12, runOutIndirect: 6,
    },
  },
  dream11_test: {
    label: 'Dream11 Test (approx.)',
    rules: {
      playingXI: 4, substitute: 4,
      perRun: 1, perFour: 4, perSix: 6,
      runMilestones: [{ at: 25, pts: 4 }, { at: 50, pts: 8 }, { at: 75, pts: 12 }, { at: 100, pts: 16 }, { at: 125, pts: 20 }, { at: 150, pts: 24 }],
      runMilestoneMode: 'highest',
      duck: { pts: -4, roles: ['bat', 'wk', 'ar'] },
      strikeRate: null,
      perWicket: 20, lbwBowledBonus: 8,
      wicketMilestones: [{ at: 4, pts: 4 }, { at: 5, pts: 8 }, { at: 6, pts: 12 }], wicketMilestoneMode: 'highest',
      perDot: 0, perMaiden: 0, economy: null,
      perCatch: 8, catchMilestones: [],
      perStumping: 12, runOutDirect: 12, runOutIndirect: 6,
    },
  },
  classic: {
    label: 'Classic (simple)',
    rules: {
      playingXI: 4, substitute: 0,
      perRun: 1, perFour: 1, perSix: 2,
      runMilestones: [{ at: 30, pts: 4 }, { at: 50, pts: 8 }, { at: 100, pts: 16 }], runMilestoneMode: 'highest',
      duck: { pts: -2, roles: ['bat', 'wk', 'ar'] },
      strikeRate: null,
      perWicket: 25, lbwBowledBonus: 8,
      wicketMilestones: [{ at: 3, pts: 4 }, { at: 4, pts: 8 }, { at: 5, pts: 16 }], wicketMilestoneMode: 'highest',
      perDot: 0, perMaiden: 12, economy: null,
      perCatch: 8, catchMilestones: [{ at: 3, pts: 4 }],
      perStumping: 12, runOutDirect: 12, runOutIndirect: 6,
    },
  },
};

export const defaultPresetFor = (format) => ({ odi: 'dream11_odi', test: 'dream11_test' }[format] || 'dream11_t20');
export const presetRules = (key) => JSON.parse(JSON.stringify((PRESETS[key] || PRESETS.dream11_t20).rules));

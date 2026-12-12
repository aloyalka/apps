import test from 'node:test';
import assert from 'node:assert/strict';
import { scorePlayer, matchInStint } from '../src/scoring/engine.js';
import { presetRules } from '../src/scoring/presets.js';
import { parseScorecard } from '../src/providers/cricketdata.js';
import { autoLink } from '../src/names.js';

const r = presetRules('dream11_t20');

test('batter 52 off 30 with 5 fours 2 sixes', () => {
  const { total } = scorePlayer({ played: 1, runs: 52, balls: 30, fours: 5, sixes: 2, out: 1 }, r, { role: 'Batter' });
  // 4 XI + 52 + 20 + 12 + 8 (50 bonus only) + SR 173.3 => +6
  assert.equal(total, 4 + 52 + 20 + 12 + 8 + 6);
});
test('duck for batter not bowler', () => {
  assert.equal(scorePlayer({ played: 1, out: 1, balls: 2 }, r, { role: 'Batsman' }).total, 4 - 2);
  assert.equal(scorePlayer({ played: 1, out: 1, balls: 2 }, r, { role: 'Bowler' }).total, 4);
});
test('bowler 4-0-20-3 with 1 lbw 10 dots', () => {
  const { total } = scorePlayer({ played: 1, ballsBowled: 24, runsConceded: 20, wickets: 3, lbwBowled: 1, dots: 10 }, r, { role: 'Bowler' });
  assert.equal(total, 4 + 90 + 8 + 4 + 10 + 4); // eco 5.0 => +4
});
test('stint window', () => {
  assert.ok(matchInStint(100, { start_at: 0, end_at: 200 }));
  assert.ok(!matchInStint(200, { start_at: 0, end_at: 200 }));
  assert.ok(matchInStint(200, { start_at: 200, end_at: null }));
});
test('scorecard parse', () => {
  const ps = parseScorecard({ scorecard: [{
    batting: [{ batsman: { id: 'a', name: 'A' }, dismissal: 'lbw', 'dismissal-text': 'lbw b B', bowler: { id: 'b', name: 'B' }, r: 10, b: 8, '4s': 1, '6s': 1 }],
    bowling: [{ bowler: { id: 'b', name: 'B' }, o: '3.2', m: 0, r: 22, w: 1 }],
    catching: [{ catcher: { id: 'c', name: 'C' }, catch: 2, stumped: 0, runout: 1 }],
  }] });
  const by = Object.fromEntries(ps.map((p) => [p.extId, p.stats]));
  assert.equal(by.a.out, 1); assert.equal(by.b.lbwBowled, 1); assert.equal(by.b.ballsBowled, 20); assert.equal(by.c.catches, 2);
});
test('autolink', () => {
  const l = autoLink([{ id: 1, name: 'V Kohli', team_label: 'RCB' }, { id: 2, name: 'Jasprit Bumrah' }], [{ extId: 'x', name: 'Virat Kohli', team: 'RCB' }, { extId: 'y', name: 'Jasprit Bumrah' }]);
  assert.equal(l.length, 2);
});

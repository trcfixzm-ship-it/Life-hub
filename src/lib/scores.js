const AREAS = ['health', 'family', 'friends', 'career', 'money', 'faith', 'learning', 'fun', 'rest'];

const round1 = (x) => Math.round(x * 10) / 10;
// rate 0..1 -> score 1..10
const rateToScore = (rate) => round1(1 + 9 * Math.max(0, Math.min(1, rate)));

// Blend what the user says (manual) with what the data says (auto). Either can be missing.
function combine(manual, auto) {
  const v = [manual, auto].filter((x) => typeof x === 'number');
  return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null;
}
function trend(scores) {
  return scores.length < 2 ? null : round1(scores[scores.length - 1] - scores[0]);
}
function weakestAreas(combinedByArea, n = 3) {
  return Object.entries(combinedByArea)
    .filter(([, s]) => typeof s === 'number')
    .sort((a, b) => a[1] - b[1])
    .slice(0, n)
    .map(([area, score]) => ({ area, score }));
}

module.exports = { AREAS, round1, rateToScore, combine, trend, weakestAreas };

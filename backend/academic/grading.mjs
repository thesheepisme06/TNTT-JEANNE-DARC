const operators = {
  gte: (a, b) => a >= b, gt: (a, b) => a > b, lte: (a, b) => a <= b, lt: (a, b) => a < b, eq: (a, b) => a === b,
};

export function validatePolicy(input, assessmentIds) {
  const reject = () => { throw new TypeError('Công thức hoặc điều kiện lên lớp không hợp lệ.'); };
  if (!input || !['weighted', 'minimum', 'maximum'].includes(input.method) || !['pending', 'ignore', 'zero'].includes(input.missing) ||
    !['held', 'marked'].includes(input.attendanceBase) || !Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 4 ||
    !Array.isArray(input.components) || !input.components.length || input.components.length > 40) reject();
  const used = new Set();
  const components = input.components.map((item) => {
    if (!item || !assessmentIds.has(item.assessment) || used.has(item.assessment) ||
      (input.method === 'weighted' && (!Number.isFinite(item.weight) || item.weight <= 0 || item.weight > 10000))) reject();
    used.add(item.assessment);
    return { assessment: item.assessment, weight: input.method === 'weighted' ? item.weight : 1 };
  });
  function rule(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 4) reject();
    if (Object.hasOwn(node, 'rules')) {
      if (!['all', 'any'].includes(node.logic) || !Array.isArray(node.rules) || !node.rules.length || node.rules.length > 8) reject();
      return { logic: node.logic, rules: node.rules.map((item) => rule(item, depth + 1)) };
    }
    const kind = node.metric;
    if (!['grade', 'attendance', 'absences', 'mark'].includes(kind) || !Object.hasOwn(operators, node.op) ||
      !Number.isFinite(node.value) || node.value < 0 || node.value > ({ grade: 10, mark: 10, attendance: 100, absences: 999 }[kind]) ||
      (kind === 'mark' && !assessmentIds.has(node.assessment))) reject();
    return { metric: kind, op: node.op, value: node.value, ...(kind === 'mark' ? { assessment: node.assessment } : {}) };
  }
  return { method: input.method, missing: input.missing, decimals: input.decimals, attendanceBase: input.attendanceBase,
    components, promotion: rule(input.promotion) };
}

export function attendanceStats(enrollment, sessions, marks) {
  const counts = { held: 0, marked: 0, present: 0, late: 0, absent: 0 };
  for (const session of sessions) {
    if (session.state !== 'held' || session.held_on < enrollment.joined_on || (enrollment.ended_on && session.held_on >= enrollment.ended_on)) continue;
    counts.held++;
    const status = marks.get(session.id)?.status;
    if (status) { counts.marked++; counts[status]++; }
  }
  return counts;
}

const round = (n, decimals) => Number(n.toFixed(decimals));
export function evaluate(policy, assessments, marks, attendance) {
  if (!policy) {
    const attendanceRate = attendance.held ? round((attendance.present + attendance.late) * 100 / attendance.held, 2) : null;
    return { grade: null, attendanceRate, promotion: 'unconfigured' };
  }
  const denominator = attendance[policy.attendanceBase];
  const attendanceRate = denominator ? round((attendance.present + attendance.late) * 100 / denominator, policy.decimals) : null;
  const scores = new Map(assessments.map(({ id, max_points }) => {
    const points = marks.get(id)?.points;
    return [id, points == null ? null : points * 10 / max_points];
  }));
  const components = policy.components.map(({ assessment, weight }) => ({ value: scores.get(assessment) ?? null, weight }));
  let grade = null;
  if (policy.missing !== 'pending' || components.every(({ value }) => value !== null)) {
    const usable = policy.missing === 'ignore' ? components.filter(({ value }) => value !== null) : components;
    if (usable.length) {
      const values = usable.map(({ value }) => value ?? 0);
      const result = policy.method === 'minimum' ? Math.min(...values) : policy.method === 'maximum' ? Math.max(...values)
        : usable.reduce((sum, { weight }, index) => sum + weight * values[index], 0) / usable.reduce((sum, { weight }) => sum + weight, 0);
      grade = round(result, policy.decimals);
    }
  }
  function check(node) {
    if (node.rules) {
      const results = node.rules.map(check);
      const decisive = node.logic === 'any';
      return results.includes(decisive) ? decisive : results.includes(null) ? null : !decisive;
    }
    const value = { grade, attendance: attendanceRate, absences: attendance.marked ? attendance.absent : null,
      mark: scores.get(node.assessment) ?? null }[node.metric];
    return value === null ? null : operators[node.op](value, node.value);
  }
  const decision = check(policy.promotion);
  return { grade, attendanceRate, promotion: decision === null ? 'pending' : decision ? 'pass' : 'fail' };
}

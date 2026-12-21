/**
 * Gives each appointment a lane so visits that overlap in time share the
 * column side by side instead of hiding one another.
 */
export function layoutLanes<T extends { start: string; end: string }>(items: T[]): { appointment: T; lane: number; lanes: number }[] {
  const sorted = [...items].sort((a, b) => +new Date(a.start) - +new Date(b.start));
  const out: { appointment: T; lane: number; lanes: number }[] = [];
  let group: typeof out = [];
  let groupEnd = 0;
  const laneEnds: number[] = [];
  const flush = () => {
    const lanes = laneEnds.length || 1;
    for (const g of group) g.lanes = lanes;
    out.push(...group);
    group = [];
    laneEnds.length = 0;
  };
  for (const appointment of sorted) {
    const start = +new Date(appointment.start);
    const end = Math.max(+new Date(appointment.end), start + 1);
    if (group.length && start >= groupEnd) flush();
    let lane = laneEnds.findIndex((e) => e <= start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = end;
    groupEnd = Math.max(groupEnd, end);
    group.push({ appointment, lane, lanes: 1 });
  }
  flush();
  return out;
}

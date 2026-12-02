// Counts update with committed items. Full reports remain available by explicit request.
export function taskPresenter() {
  const states = new WeakMap();
  let revision = 0;
  function summary(t, changed = []) {
    let row = states.get(t);
    if (!row) {
      row = { seen: new Map(), counts: { success: 0, failed: 0, conflict: 0 } };
      states.set(t, row);
      changed = t.items;
    }
    for (const i of changed) {
      const before = row.seen.get(i.id);
      if (before === i.state) continue;
      if (Object.hasOwn(row.counts, before)) row.counts[before]--;
      if (Object.hasOwn(row.counts, i.state)) row.counts[i.state]++;
      row.seen.set(i.id, i.state);
    }
    return {
      id: t.id,
      name: t.name,
      state: t.state,
      mode: t.mode,
      spec: t.spec,
      output: t.output,
      total: t.items.length,
      ...row.counts,
    };
  }
  return {
    get revision() { return revision; },
    snapshot: (tasks, error) => ({
      revision,
      error,
      tasks: tasks.map((t) => summary(t)),
    }),
    change: (t, items, error) => ({
      revision: ++revision,
      error,
      task: t ? summary(t, items) : null,
    }),
    page: (t, page) => {
      if (!Number.isSafeInteger(page) || page < 0) throw Error("无效的页码");
      const total=t.items.length;
      page=Math.min(page,Math.max(0,Math.ceil(total/50)-1));
      const items=t.items
        .slice(page * 50, page * 50 + 50)
        .map(({ id, name, error, state }) => ({ id, name, error, state }));
      return {page,total,items};
    },
  };
}

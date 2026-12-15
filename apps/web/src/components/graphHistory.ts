export const graphLimit = 300;
export const graphCommand =
  'git --no-pager log --branches --topo-order --no-color --no-show-signature --decorate=short "--decorate-refs=refs/heads/*" --decorate-refs=HEAD -n ' +
  graphLimit +
  ' "--format=T3G:%H|%P|%at|%D|%an|%s%n%b%nT3END:%H"';

export interface GraphCommit {
  hash: string;
  parents: string[];
  time: number;
  refs: string[];
  author: string;
  subject: string;
  body: string;
}

export function parseGraph(history: string): GraphCommit[] {
  const commits = new Map<string, GraphCommit>();
  const output = history.replace(/\r+\n/g, "\n");
  let end = 0;
  for (const match of output.matchAll(
    /T3G:([a-f0-9]{40,64})\|([a-f0-9 ]*)\|(\d+)\|([^|\r\n]*)\|([^|\r\n]*)\|([^\r\n]*)/g,
  )) {
    const [, hash, parents, time, refs, author, subject] = match;
    if (!hash || match.index < end) continue;
    const start = match.index + match[0].length;
    const marker = "\nT3END:" + hash;
    const stop = output.indexOf(marker, start);
    if (stop !== -1) end = stop + marker.length;
    commits.set(hash, {
      hash,
      parents: parents?.split(" ").filter(Boolean) ?? [],
      time: Number(time) * 1000,
      refs: refs?.split(", ").filter(Boolean) ?? [],
      author: author ?? "",
      subject: subject ?? "",
      body: stop === -1 ? "" : output.slice(start, stop).trim(),
    });
  }
  return Array.from(commits.values());
}

// A lane tracks a parent still to be visited. Reuse the current lane for
// the first parent and join an existing lane when two histories converge.
export function graphRows(commits: readonly GraphCommit[], branch: string) {
  const lanes: string[] = [];
  const visible = new Set<string>();
  if (branch) for (const c of commits) if (c.refs.includes(branch)) visible.add(c.hash);
  return commits.flatMap((commit) => {
    if (branch && !visible.has(commit.hash)) return [];
    for (const parent of commit.parents) visible.add(parent);
    const before = [...lanes];
    let lane = lanes.indexOf(commit.hash);
    if (lane === -1) lane = lanes.length;
    else lanes.splice(lane, 1);
    let insert = lane;
    for (const parent of commit.parents)
      if (!lanes.includes(parent)) lanes.splice(insert++, 0, parent);
    const edges = before.flatMap((hash, from) =>
      hash === commit.hash ? [] : [{ from, to: lanes.indexOf(hash), start: 0 }],
    );
    for (const parent of commit.parents)
      edges.push({ from: lane, to: lanes.indexOf(parent), start: 24 });
    return [{ commit, lane, incoming: before.includes(commit.hash), edges }];
  });
}

// Wallet clustering.
//
// NOTE: `cluster` is currently unwired — the Clusters section was pulled from
// the UI pending a rework. The code is kept intact and tested rather than
// deleted, so putting it back means re-importing it in lib/scan.js and
// restoring the section in app/page.js. `deployerHops` below is still very much
// live: the team and insider_linked labels depend on it.
//
// The one thing that breaks naive versions of this: exchanges. Every wallet on
// Solana is two hops from a CEX hot wallet, so if you leave those nodes in the
// graph, union-find collapses all 50 holders into a single cluster and the
// output looks authoritative while meaning nothing.
//
// HUB_DEGREE_LIMIT removes them without a label list: any address funding more
// than N of your holders is infrastructure, not a person.

const HUB_DEGREE_LIMIT = 8;
const CLUSTER_THRESHOLD = 0.8;

const EDGE_WEIGHTS = {
  funded: 1.0, // A sent SOL directly to B
  common_funder: 0.8, // A and B funded by the same non-hub address
  same_slot: 0.4, // entered in the same slot
  same_amount: 0.5, // near-identical position size
};

class UnionFind {
  constructor() {
    this.parent = new Map();
  }
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    while (this.parent.get(x) !== x) {
      this.parent.set(x, this.parent.get(this.parent.get(x)));
      x = this.parent.get(x);
    }
    return x;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

export function cluster(holders, { knownHubs = [], threshold = CLUSTER_THRESHOLD } = {}) {
  const byFunder = new Map();
  for (const h of holders) {
    if (!h.funder) continue;
    if (!byFunder.has(h.funder)) byFunder.set(h.funder, []);
    byFunder.get(h.funder).push(h.owner);
  }

  const hubs = new Set(knownHubs);
  for (const [addr, kids] of byFunder) {
    if (kids.length > HUB_DEGREE_LIMIT) hubs.add(addr);
  }

  const owners = new Set(holders.map((h) => h.owner));
  const edges = [];

  for (const h of holders) {
    if (h.funder && !hubs.has(h.funder) && owners.has(h.funder)) {
      edges.push([h.funder, h.owner, "funded", `${h.funder} funded ${h.owner} directly`]);
    }
  }

  for (const [funder, kids] of byFunder) {
    if (hubs.has(funder) || kids.length < 2) continue;
    pairs(kids, (a, b) => edges.push([a, b, "common_funder", `both funded by ${funder}`]));
  }

  for (const [slot, group] of groupBy(holders.filter((h) => h.entrySlot), (h) => h.entrySlot)) {
    if (group.length < 2 || group.length > 20) continue;
    pairs(group.map((h) => h.owner), (a, b) =>
      edges.push([a, b, "same_slot", `entered together in slot ${slot}`])
    );
  }

  for (const group of groupBy(holders.filter((h) => h.amount), (h) => sizeBucket(h.amount)).values()) {
    if (group.length < 3 || group.length > 15) continue;
    pairs(group.map((h) => h.owner), (a, b) =>
      edges.push([a, b, "same_amount", "near-identical position size"])
    );
  }

  // Sum weights per pair, then union anything over the threshold. A lone
  // same_slot edge (0.4) is not enough on its own. same_slot plus same_amount
  // (0.9) is. That is deliberate.
  const weight = new Map();
  const evidence = new Map();
  for (const [a, b, kind, note] of edges) {
    const key = [a, b].sort().join("|");
    weight.set(key, (weight.get(key) ?? 0) + EDGE_WEIGHTS[kind]);
    if (!evidence.has(key)) evidence.set(key, new Set());
    evidence.get(key).add(note);
  }

  const uf = new UnionFind();
  for (const h of holders) uf.find(h.owner);
  for (const [key, w] of weight) {
    if (w >= threshold) {
      const [a, b] = key.split("|");
      uf.union(a, b);
    }
  }

  const groups = new Map();
  for (const h of holders) {
    const root = uf.find(h.owner);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(h);
  }

  const clusters = [];
  const assignment = new Map();
  let id = 0;

  for (const members of [...groups.values()].sort((a, b) => b.length - a.length)) {
    if (members.length < 2) continue;
    id++;
    for (const m of members) assignment.set(m.owner, id);

    const why = new Set();
    for (const [key, w] of weight) {
      if (w < threshold) continue;
      const [a, b] = key.split("|");
      if (assignment.get(a) === id && assignment.get(b) === id) {
        for (const note of evidence.get(key) ?? []) why.add(note);
      }
    }

    clusters.push({
      id,
      size: members.length,
      pct: members.reduce((s, m) => s + m.pctCirculating, 0),
      members: members.map((m) => m.owner),
      why: [...why].slice(0, 4),
    });
  }

  return { clusters, assignment, hubs: [...hubs] };
}

// BFS outward from the deployer over funding edges.
// funderMap is { wallet: funder }, inverted here so we walk deployer to funded.
export function deployerHops(deployer, funderMap, maxHops = 5) {
  const children = new Map();
  for (const [wallet, funder] of Object.entries(funderMap)) {
    if (!funder) continue;
    if (!children.has(funder)) children.set(funder, []);
    children.get(funder).push(wallet);
  }

  const hops = { [deployer]: 0 };
  const queue = [deployer];
  while (queue.length) {
    const node = queue.shift();
    if (hops[node] >= maxHops) continue;
    for (const kid of children.get(node) ?? []) {
      if (hops[kid] === undefined) {
        hops[kid] = hops[node] + 1;
        queue.push(kid);
      }
    }
  }
  return hops;
}

// Round to N significant figures so "basically the same buy" collides.
function sizeBucket(amount, precision = 3) {
  const s = amount.toString();
  return s.length <= precision ? s : s.slice(0, precision) + "0".repeat(s.length - precision);
}

function groupBy(arr, keyFn) {
  const m = new Map();
  for (const x of arr) {
    const k = keyFn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

function pairs(list, fn) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) fn(list[i], list[j]);
  }
}

// Evidence strings carry full addresses. Shortening for display is the
// renderer's job, so the address stays linkable rather than becoming a stub.

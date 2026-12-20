#!/usr/bin/env node

// Deterministic economic stress simulation of the Single-Leg portion of
// OpenProtocolParticipation.sol. Amounts are whole USDT because every value in
// the published Single-Leg table is a whole token amount.

const MEMBERS = Number(process.argv[2] || 50_000);

const NEED_MEMBERS = [0, 10, 40, 35, 60, 250, 600, 1_000, 1_500, 2_500, 3_700];
const NEED_DIRECTS = [0, 1, 3, 4, 7, 11, 15, 20, 25, 30, 35];
const OWN_INCOME = [0, 6, 15, 35, 50, 150, 500, 1_500, 3_500, 10_000, 15_000];
const UPLINE_INCOME = [0, 1, 2, 3, 5, 10, 30, 100, 400, 1_000, 2_500];

function simulate(name, sponsorFor) {
  const sponsor = new Int32Array(MEMBERS);
  sponsor.fill(-1);
  const directs = new Uint32Array(MEMBERS);
  const rank = new Uint8Array(MEMBERS);
  rank[0] = 1;
  const teamByLevel = Array.from({ length: 5 }, () => new Uint32Array(MEMBERS));
  const primaryPosition = new Uint32Array(MEMBERS);
  const reentryPosition = new Uint32Array(MEMBERS);
  const reentryBaseline = new Uint32Array(MEMBERS);
  const primaryLevel = new Uint8Array(MEMBERS);
  const reentryLevel = new Uint8Array(MEMBERS);
  const pending = new Float64Array(MEMBERS);
  const credited = new Float64Array(MEMBERS);
  const lineOwner = [0]; // Solidity positions are one-based.
  primaryPosition[0] = 1;
  lineOwner[1] = 0;

  const cursor = new Uint32Array(11);
  cursor.fill(1);
  const reached = new Uint32Array(11);
  const behind = new Uint32Array(11);
  const payoutQueue = [];
  let reserve = 0;
  let contributed = 0;
  let queuedGross = 0;
  let settledGross = 0;
  let reentries = 0;

  function updateRank(account) {
    const d = directs[account];
    let next = d === 0 ? 1 : 0;
    if (d >= 4) {
      if (teamByLevel[4][account] >= 300) next = 5;
      else if (teamByLevel[3][account] >= 64) next = 4;
      else if (teamByLevel[2][account] >= 16) next = 3;
      else next = 2;
    }
    if (rank[account] !== next) {
      rank[account] = next;
      payoutQueue.push(account);
    }
  }

  function cap(account) {
    if (rank[account] === 5) return Number.POSITIVE_INFINITY;
    return [60, 60, 150, 300, 1_500][rank[account]];
  }

  function queue(account, amount) {
    if (account < 0 || amount === 0) return;
    pending[account] += amount;
    queuedGross += amount;
    payoutQueue.push(account);
  }

  function settle(account) {
    const amount = pending[account];
    const capacity = cap(account) - credited[account];
    if (amount === 0 || amount > reserve || amount > capacity) return;
    pending[account] = 0;
    credited[account] += amount;
    reserve -= amount;
    settledGross += amount;
  }

  function flush() {
    while (payoutQueue.length) settle(payoutQueue.pop());
  }

  function levelOf(position) {
    const owner = lineOwner[position];
    return primaryPosition[owner] === position ? primaryLevel[owner] : reentryLevel[owner];
  }

  function addPosition(owner) {
    lineOwner.push(owner);
    return lineOwner.length - 1;
  }

  function processPosition(position) {
    const account = lineOwner[position];
    const primary = primaryPosition[account] === position;
    let qualifyingDirects = directs[account];
    if (!primary) qualifyingDirects -= reentryBaseline[account];
    let level = (primary ? primaryLevel[account] : reentryLevel[account]) + 1;

    while (level <= 10 && position < cursor[level] && qualifyingDirects >= NEED_DIRECTS[level]) {
      let own = OWN_INCOME[level];
      if (level === 3 && primary) {
        own -= 9;
        reentryBaseline[account] = directs[account];
        reentryPosition[account] = addPosition(account);
        reentries++;
      }
      queue(account, own);
      const u1 = sponsor[account];
      const u2 = u1 < 0 ? -1 : sponsor[u1];
      const upper = UPLINE_INCOME[level];
      if (u1 >= 0 && directs[u1] >= 2) queue(u1, upper);
      if (u2 >= 0 && directs[u2] >= 2) queue(u2, upper);
      if (primary) primaryLevel[account] = level;
      else reentryLevel[account] = level;
      reached[level]++;
      if (level > 1 && level < 10 && position < cursor[level + 1]) behind[level + 1]++;
      level++;
    }
  }

  function sweepLine() {
    for (let level = 1; level <= 10; level++) {
      for (;;) {
        const position = cursor[level];
        if (position >= lineOwner.length) break;
        const qualified = level <= 2
          ? lineOwner.length - 1 - position
          : reached[level - 1] - behind[level] - (levelOf(position) >= level - 1 ? 1 : 0);
        if (qualified < NEED_MEMBERS[level]) break;
        cursor[level] = position + 1;
        if (level > 2 && levelOf(position) >= level - 1) behind[level]++;
        processPosition(position);
      }
    }
  }

  function processSingleLeg(account) {
    processPosition(primaryPosition[account]);
    if (reentryPosition[account]) processPosition(reentryPosition[account]);
    sweepLine();
  }

  for (let account = 1; account < MEMBERS; account++) {
    rank[account] = 1;
    const parent = sponsorFor(account);
    sponsor[account] = parent;
    if (reentryBaseline[parent] === 0) reentryBaseline[parent] = directs[parent];
    directs[parent]++;

    let ancestor = parent;
    for (let level = 1; level <= 4 && ancestor >= 0; level++) {
      teamByLevel[level][ancestor]++;
      ancestor = sponsor[ancestor];
    }
    ancestor = parent;
    for (let depth = 0; depth < 10 && ancestor >= 0; depth++) {
      updateRank(ancestor);
      ancestor = sponsor[ancestor];
    }

    primaryPosition[account] = addPosition(account);
    processSingleLeg(parent);
    reserve += 9;
    contributed += 9;
    flush();
  }

  // Model a permissionless keeper calling syncSingleLeg for every member once
  // after growth stops. Join-order is used to make settlement deterministic.
  for (let account = 0; account < MEMBERS; account++) {
    updateRank(account);
    processSingleLeg(account);
    payoutQueue.push(account);
    flush();
  }

  let pendingGross = 0;
  let pendingMembers = 0;
  let rankBlocked = 0;
  for (let account = 0; account < MEMBERS; account++) {
    pendingGross += pending[account];
    if (pending[account] !== 0) {
      pendingMembers++;
      if (pending[account] > cap(account) - credited[account]) rankBlocked += pending[account];
    }
  }

  return {
    scenario: name,
    members: MEMBERS,
    paidRegistrations: MEMBERS - 1,
    contributed,
    positions: lineOwner.length - 1,
    reentries,
    queuedGross,
    settledGross,
    reserve,
    pendingGross,
    pendingMembers,
    rankBlocked,
    reached: Array.from(reached.slice(1)),
  };
}

const scenarios = [
  ["Star (everyone under genesis)", () => 0],
  ["Chain (one direct each)", account => account - 1],
  ["Binary breadth-first", account => Math.floor((account - 1) / 2)],
  ["Ternary breadth-first", account => Math.floor((account - 1) / 3)],
  ["4-ary breadth-first", account => Math.floor((account - 1) / 4)],
  ["10-ary breadth-first", account => Math.floor((account - 1) / 10)],
];

const results = scenarios.map(([name, sponsorFor]) => simulate(name, sponsorFor));
console.table(results.map(result => ({
  scenario: result.scenario,
  contributed: result.contributed,
  queued: result.queuedGross,
  paid: result.settledGross,
  reserve: result.reserve,
  pending: result.pendingGross,
  pendingMembers: result.pendingMembers,
  reentries: result.reentries,
})));
for (const result of results) {
  console.log(`${result.scenario}: levels reached L1-L10 = ${result.reached.join(", ")}; rank-blocked pending = ${result.rankBlocked} USDT`);
}


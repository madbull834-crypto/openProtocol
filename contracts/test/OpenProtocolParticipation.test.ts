import { expect } from "chai";
import { artifacts, ethers, upgrades } from "hardhat";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";

describe("OpenProtocolParticipation", function () {
  const WEEK = 7 * 24 * 60 * 60;
  const WEEK_SHIFT = 3 * 24 * 60 * 60 + 17 * 60 * 60 + 31 * 60;

  async function fixture() {
    const [genesis, alice, bob, carol, dave, development] = await ethers.getSigners();
    const token = await ethers.deployContract("MockUSDT");
    const factory = await ethers.getContractFactory("OpenProtocolParticipation");
    const protocol = await upgrades.deployProxy(factory, [
      await token.getAddress(), development.address, genesis.address,
    ], { initializer: "initialize", kind: "uups" });
    const ticket = 30_000_000n;
    for (const member of [alice, bob, carol, dave]) {
      await token.mint(member.address, ticket);
      await token.connect(member).approve(await protocol.getAddress(), ticket);
    }
    return { genesis, alice, bob, carol, dave, development, token, protocol, ticket };
  }

  async function addMembers(protocol: any, token: any, sponsor: string, count: number) {
    const members = [];
    for (let i = 0; i < count; i++) {
      const member = ethers.Wallet.createRandom().connect(ethers.provider);
      await ethers.provider.send("hardhat_setBalance", [member.address, "0x56BC75E2D63100000"]);
      await token.mint(member.address, 30_000_000n);
      await token.connect(member).approve(await protocol.getAddress(), 30_000_000n);
      await protocol.connect(member).register(sponsor);
      members.push(member);
    }
    return members;
  }

  const reason = (name: string) => ethers.keccak256(ethers.toUtf8Bytes(name));
  const DIRECT = reason("DIRECT_INCOME");
  const UPLINE = reason("TEN_LEVEL_UPLINE");
  const SINGLE = reason("SINGLE_LEG_INCOME");
  const WORKING = reason("WORKING_LEVEL_INCOME");
  const NON_WORKING = reason("NON_WORKING_MATRIX_INCOME");
  const pendingOf = { [SINGLE]: "pendingSingleLegIncome", [WORKING]: "pendingWorkingPoolIncome", [NON_WORKING]: "pendingNonWorkingPoolIncome" };

  /** Pool income earned by `account`: already paid to the wallet plus still queued (unbacked or direct-locked). */
  async function pool(protocol: any, account: string, kind: string): Promise<bigint> {
    return (await protocol.incomeByReason(account, kind)) + (await protocol[pendingOf[kind]](account));
  }

  /** Income of one kind paid or credited to every member. */
  async function totalIncome(protocol: any, kind: string): Promise<bigint> {
    let total = 0n;
    for (let id = 1n; id <= await protocol.memberCount(); id++) total += await protocol.incomeByReason(await protocol.memberById(id), kind);
    return total;
  }

  /** Reads a private mapping(uint8 => mapping(uint64 => uint64)) for storage-level invariants. */
  async function privateNestedUint64(protocol: any, label: string, first: number, second: bigint): Promise<bigint> {
    const build = await artifacts.getBuildInfo("src/OpenProtocolParticipation.sol:OpenProtocolParticipation");
    const layout = build!.output.contracts["src/OpenProtocolParticipation.sol"].OpenProtocolParticipation.storageLayout;
    const base = BigInt(layout.storage.find((entry: any) => entry.label === label)!.slot);
    const outer = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint8", "uint256"], [first, base]));
    const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint64", "bytes32"], [second, outer]));
    return BigInt(await ethers.provider.getStorage(await protocol.getAddress(), slot));
  }

  async function setAddressUint8(protocol: any, label: string, account: string, value: number) {
    const build = await artifacts.getBuildInfo("src/OpenProtocolParticipation.sol:OpenProtocolParticipation");
    const layout = build!.output.contracts["src/OpenProtocolParticipation.sol"].OpenProtocolParticipation.storageLayout;
    const base = BigInt(layout.storage.find((entry: any) => entry.label === label)!.slot);
    const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [account, base]));
    await ethers.provider.send("hardhat_setStorageAt", [
      await protocol.getAddress(), slot, ethers.zeroPadValue(ethers.toBeHex(value), 32),
    ]);
  }

  async function setAddressUint8Uint8(protocol: any, label: string, account: string, key: number, value: number) {
    const build = await artifacts.getBuildInfo("src/OpenProtocolParticipation.sol:OpenProtocolParticipation");
    const layout = build!.output.contracts["src/OpenProtocolParticipation.sol"].OpenProtocolParticipation.storageLayout;
    const base = BigInt(layout.storage.find((entry: any) => entry.label === label)!.slot);
    const outer = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [account, base]));
    const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint8", "bytes32"], [key, outer]));
    await ethers.provider.send("hardhat_setStorageAt", [
      await protocol.getAddress(), slot, ethers.zeroPadValue(ethers.toBeHex(value), 32),
    ]);
  }

  async function privateAddressUint8(protocol: any, label: string, account: string, key: number): Promise<bigint> {
    const base = await storageSlot(label);
    const outer = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [account, base]));
    const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint8", "bytes32"], [key, outer]));
    return BigInt(await ethers.provider.getStorage(await protocol.getAddress(), slot));
  }

  async function storageSlot(label: string): Promise<bigint> {
    const build = await artifacts.getBuildInfo("src/OpenProtocolParticipation.sol:OpenProtocolParticipation");
    const layout = build!.output.contracts["src/OpenProtocolParticipation.sol"].OpenProtocolParticipation.storageLayout;
    return BigInt(layout.storage.find((entry: any) => entry.label === label)!.slot);
  }

  async function setUint256(protocol: any, label: string, value: bigint) {
    await ethers.provider.send("hardhat_setStorageAt", [
      await protocol.getAddress(), ethers.toBeHex(await storageSlot(label), 32), ethers.toBeHex(value, 32),
    ]);
  }

  async function getUint256(protocol: any, label: string) {
    return BigInt(await ethers.provider.getStorage(await protocol.getAddress(), await storageSlot(label)));
  }

  async function setUint256Uint8Uint256(protocol: any, label: string, outerKey: bigint, innerKey: number, value: bigint) {
    const base = await storageSlot(label);
    const outer = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "uint256"], [outerKey, base]));
    const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint8", "bytes32"], [innerKey, outer]));
    await ethers.provider.send("hardhat_setStorageAt", [await protocol.getAddress(), slot, ethers.toBeHex(value, 32)]);
  }

  async function setUint8Uint64(protocol: any, label: string, key: number, value: bigint) {
    const base = await storageSlot(label);
    const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["uint8", "uint256"], [key, base]));
    await ethers.provider.send("hardhat_setStorageAt", [await protocol.getAddress(), slot, ethers.toBeHex(value, 32)]);
  }

  function currentWeek(timestamp: number) {
    return BigInt(Math.floor((timestamp + WEEK_SHIFT) / WEEK));
  }

  async function closeCurrentWeek(protocol: any) {
    const week = currentWeek((await ethers.provider.getBlock("latest"))!.timestamp);
    await ethers.provider.send("evm_increaseTime", [WEEK]);
    await ethers.provider.send("evm_mine", []);
    await protocol.closeWeek(week);
    return week;
  }

  it("creates genesis and atomically records a 30 USDT registration", async function () {
    const { genesis, alice, protocol, token, ticket } = await fixture();
    expect(await protocol.ticketPrice()).to.equal(30_000_000n);
    // 15 Working, 5 Non-Working + 9 Single-Leg (reported together), 1 Superstar.
    await expect(protocol.connect(alice).register(genesis.address))
      .to.emit(protocol, "ParticipationAllocated")
      .withArgs(alice.address, 15_000_000n, 14_000_000n, 1_000_000n);
    // $9 Single-Leg + $5 Non-Working + $3 of missing Working uplines share one reserve.
    expect(await protocol.singleLegReserve()).to.equal(17_000_000n);
    expect(await protocol.superstarReserve()).to.equal(1_000_000n);
    // The sponsor's 12 USDT direct income is paid out in the same transaction: 9.6 net + 0.6 development.
    expect(await token.balanceOf(await protocol.getAddress())).to.equal(ticket - 10_200_000n);
    expect((await protocol.getParticipant(alice.address)).id).to.equal(2);
    expect(await protocol.totalParticipated()).to.equal(ticket);
  });

  it("lets a registered sponsor pay to register another wallet", async function () {
    const { genesis, alice, protocol, token, ticket } = await fixture();
    const aliceBalance = await token.balanceOf(alice.address);
    await token.mint(genesis.address, ticket);
    await token.connect(genesis).approve(await protocol.getAddress(), ticket);

    await expect(protocol.connect(genesis).registerFor(alice.address))
      .to.emit(protocol, "ParticipantRegistered")
      .withArgs(alice.address, genesis.address, 2, anyValue);

    const participant = await protocol.getParticipant(alice.address);
    expect(participant.id).to.equal(2);
    expect(participant.sponsor).to.equal(genesis.address);
    expect((await protocol.getParticipant(genesis.address)).directCount).to.equal(1);
    expect(await protocol.memberById(2)).to.equal(alice.address);
    expect(await protocol.singleLegReentries(alice.address) + 1n).to.equal(1);
    expect((await protocol.singleLegInfo(alice.address)).primary).to.equal(2);
    expect(await token.balanceOf(alice.address)).to.equal(aliceBalance);
    expect(await token.balanceOf(genesis.address)).to.equal(9_600_000n); // direct income, paid straight back
    expect(await token.balanceOf(await protocol.getAddress())).to.equal(ticket - 10_200_000n);
    expect(await protocol.totalParticipated()).to.equal(ticket);
  });

  it("pays 12 USDT for the 1st direct, uses the 2nd for the upgrade and pays again from the 3rd", async function () {
    const { genesis, alice, bob, carol, protocol } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    // 1st direct: 12 USDT to the sponsor (Working Level 1 income) and 3 USDT to the uplines.
    expect(await protocol.incomeByReason(genesis.address, DIRECT)).to.equal(12_000_000n);
    await protocol.connect(bob).register(genesis.address);
    // 2nd direct: the whole 15 USDT is the sponsor's auto-upgrade into Level 2.
    expect(await protocol.incomeByReason(genesis.address, DIRECT)).to.equal(12_000_000n);
    expect(await protocol.workingLevel(genesis.address)).to.equal(1);
    expect(await pool(protocol, genesis.address, WORKING)).to.equal(0n); // Level 1 is not paid twice
    await protocol.connect(carol).register(genesis.address);
    expect(await protocol.incomeByReason(genesis.address, DIRECT)).to.equal(24_000_000n);
    expect(await protocol.workingPositionsFilled(genesis.address, 1)).to.equal(3n);
    // The legacy per-pool slot stays zero; retained Working funds are in the shared reserve.
    expect(await protocol.singleLegReserve()).to.be.greaterThan(21_000_000n);
  });

  it("pays 10% to the sponsor's first upline after the 80% direct share", async function () {
    const { genesis, alice, bob, carol, dave, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    await protocol.connect(bob).register(genesis.address);
    await protocol.connect(carol).register(alice.address);
    await protocol.connect(dave).register(alice.address);
    const genesisBefore = await protocol.incomeByReason(genesis.address, UPLINE);
    const [third] = await addMembers(protocol, token, alice.address, 1);
    expect(third).to.not.equal(undefined);
    expect(await protocol.incomeByReason(alice.address, DIRECT)).to.equal(24_000_000n); // dave and the third, not carol
    expect((await protocol.incomeByReason(genesis.address, UPLINE)) - genesisBefore).to.equal(1_500_000n);
  });

  it("starts at one star, becomes unranked with 1–3 directs, and reaches two star with four", async function () {
    const { genesis, alice, bob, carol, dave, protocol } = await fixture();
    expect(await protocol.starRank(genesis.address)).to.equal(1);
    await protocol.connect(alice).register(genesis.address);
    expect(await protocol.starRank(genesis.address)).to.equal(0);
    expect(await protocol.clubMemberCount(1)).to.equal(1); // alice only
    for (const member of [bob, carol]) await protocol.connect(member).register(genesis.address);
    expect(await protocol.starRank(genesis.address)).to.equal(0);
    await protocol.connect(dave).register(genesis.address);
    expect(await protocol.teamCount(genesis.address)).to.equal(4);
    // Working Level 1 = 2 directs; Level 2 needs 4 members at depth 2, and there are none.
    expect(await protocol.workingLevel(genesis.address)).to.equal(1);
    // Non-Working Level 1 fills with the first 2 entries; genesis has no upline to host its Level 2 entry.
    expect(await protocol.nonWorkingLevel(genesis.address)).to.equal(1);
    expect(await protocol.starRank(genesis.address)).to.equal(2);
    expect(await protocol.starRank(alice.address)).to.equal(1);
  });

  it("reaches 3 Star with 4 directs and 16 members at referral level 2 (4+4)", async function () {
    const { genesis, protocol, token } = await fixture();
    const directs = await addMembers(protocol, token, genesis.address, 4);
    expect(await protocol.starRank(genesis.address)).to.equal(2);
    for (const [index, direct] of directs.entries()) {
      await addMembers(protocol, token, direct.address, 4);
      // 3 Star only once the 16th member lands on level 2.
      expect(await protocol.starRank(genesis.address)).to.equal(index === 3 ? 3 : 2);
    }
    expect(await privateAddressUint8(protocol, "levelTeamCount", genesis.address, 1)).to.equal(4n);
    expect(await privateAddressUint8(protocol, "levelTeamCount", genesis.address, 2)).to.equal(16n);
    // Each direct has 4 directs of its own, so they are 2 Star.
    expect(await protocol.starRank(directs[0].address)).to.equal(2);
  });

  it("requires at least 4 directs to rank and holds 3 Star royalty until 8 directs", async function () {
    const { genesis, alice, bob, carol, dave, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    await addMembers(protocol, token, alice.address, 15);
    await addMembers(protocol, token, alice.address, 1);
    // The team condition is met, but one direct remains Unranked and receives no club allocation.
    expect(await protocol.starRank(genesis.address)).to.equal(0);
    expect(await protocol.pendingClubReward(genesis.address)).to.equal(0n);

    for (const member of [bob, carol, dave]) await protocol.connect(member).register(genesis.address);
    expect(await protocol.starRank(genesis.address)).to.equal(3);
    expect(await protocol.royaltyClaimable(genesis.address)).to.equal(false); // 4 directs: not yet 8

    await protocol.connect(alice).claim(); // funds every club with 3% of alice's new withdrawal
    await closeCurrentWeek(protocol);
    const earned = await protocol.pendingClubReward(genesis.address);
    expect(earned).to.be.greaterThan(0n);
    expect(await protocol.withdrawable(genesis.address)).to.equal(0n);

    await addMembers(protocol, token, genesis.address, 4);
    expect(await protocol.royaltyClaimable(genesis.address)).to.equal(true);
    await expect(protocol.connect(genesis).claim())
      .to.emit(protocol, "RewardCredited")
      .withArgs(genesis.address, earned, ethers.keccak256(ethers.toUtf8Bytes("STAR_CLUB_ROYALTY")));
    expect(await protocol.heldRoyalty(genesis.address)).to.equal(0n);
  });

  it("uses exclusive cumulative directs 1, 3 and 5 for Main Levels 1–3", async function () {
    const { genesis, alice, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    for (let level = 1; level <= 3; level++) await setUint8Uint64(protocol, "lineCursor", level, 1_000n);
    await addMembers(protocol, token, alice.address, 1);
    expect(await protocol.singleLegLevel(alice.address)).to.equal(1);
    await addMembers(protocol, token, alice.address, 2);
    expect(await protocol.singleLegLevel(alice.address)).to.equal(2);
    await addMembers(protocol, token, alice.address, 1);
    expect(await protocol.singleLegLevel(alice.address)).to.equal(2);
    await addMembers(protocol, token, alice.address, 1);
    expect(await protocol.singleLegLevel(alice.address)).to.equal(3);
    expect(await protocol.singleLegReentries(alice.address)).to.equal(1);
  });

  it("pays 1/0.1 and 2/0.2 USDT to U1/U2 at Single-Leg Levels 1 and 2", async function () {
    const { genesis, alice, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    const [genesisSecond] = await addMembers(protocol, token, genesis.address, 1);
    const [bob] = await addMembers(protocol, token, alice.address, 1);
    await addMembers(protocol, token, alice.address, 1);

    // Bob has ten global positions after him but no direct, while both of his uplines have two directs.
    await addMembers(protocol, token, genesisSecond.address, 9);
    expect(await protocol.singleLegLevel(bob.address)).to.equal(0);
    const u1Before = await protocol.incomeByReason(alice.address, SINGLE);
    const u2Before = await protocol.incomeByReason(genesis.address, SINGLE);

    await addMembers(protocol, token, bob.address, 1);
    expect(await protocol.singleLegLevel(bob.address)).to.equal(1);
    expect((await protocol.incomeByReason(alice.address, SINGLE)) - u1Before).to.equal(1_000_000n);
    expect((await protocol.incomeByReason(genesis.address, SINGLE)) - u2Before).to.equal(100_000n);

    // Reach forty positions after Bob, then give him the second and third personal directs.
    await addMembers(protocol, token, genesisSecond.address, 29);
    await addMembers(protocol, token, bob.address, 1);
    const level2U1Before = await protocol.incomeByReason(alice.address, SINGLE);
    const level2U2Before = await protocol.incomeByReason(genesis.address, SINGLE);
    await addMembers(protocol, token, bob.address, 1);
    expect(await protocol.singleLegLevel(bob.address)).to.equal(2);
    expect((await protocol.incomeByReason(alice.address, SINGLE)) - level2U1Before).to.equal(2_000_000n);
    expect((await protocol.incomeByReason(genesis.address, SINGLE)) - level2U2Before).to.equal(200_000n);
  });

  it("completes Working Level 2 at four positions", async function () {
    const { genesis, alice, bob, carol, dave, protocol, token } = await fixture();
    for (const member of [alice, bob, carol, dave]) await protocol.connect(member).register(genesis.address);
    // Level 1 completed by the 2nd direct (its 15 USDT is the upgrade); genesis has no upline to host Level 2.
    expect(await protocol.workingLevel(genesis.address)).to.equal(1);
    expect(await pool(protocol, genesis.address, WORKING)).to.equal(0n);
    // Positions 1–2 fully fund the next 30 USDT entry. Positions 3 and 4 pay 12 USDT each,
    // but the level advances only after all four positions have filled.
    for (const [index, direct] of [alice, bob, carol, dave].entries()) {
      await addMembers(protocol, token, direct.address, 2);
      expect(await protocol.workingPositionsFilled(genesis.address, 2)).to.equal(index + 1);
      expect(await protocol.workingLevel(genesis.address)).to.equal(index < 3 ? 1 : 2);
      expect(await pool(protocol, genesis.address, WORKING)).to.equal(
        index < 2 ? 0n : index === 2 ? 12_000_000n : 24_000_000n,
      );
    }
    expect(await protocol.workingLevel(genesis.address)).to.equal(2);
    await protocol.syncWorkingUpgrade(genesis.address);
    expect(await pool(protocol, genesis.address, WORKING)).to.equal(24_000_000n);
  });

  it("completes Working Level 3 only after its six team positions fill", async function () {
    const { genesis, protocol, token } = await fixture();
    const directs = await addMembers(protocol, token, genesis.address, 6);
    const children = new Map<string, any[]>();

    // Each direct first enters Level 2. Four of their own Level-2 entries then advance them into Level 3.
    for (const direct of directs) children.set(direct.address, await addMembers(protocol, token, direct.address, 2));
    expect(await protocol.workingLevel(genesis.address)).to.equal(2);
    // Four regular Level-2 positions pay 24 USDT; the next two root-overflow positions pay 12 USDT each.
    expect(await pool(protocol, genesis.address, WORKING)).to.equal(48_000_000n);

    for (const [index, direct] of directs.entries()) {
      const level2Entries = [...children.get(direct.address)!, ...await addMembers(protocol, token, direct.address, 2)];
      for (const entry of level2Entries) await addMembers(protocol, token, entry.address, 2);
      expect(await protocol.workingPositionsFilled(genesis.address, 3)).to.equal(index + 1);
      expect(await protocol.workingLevel(genesis.address)).to.equal(index < 5 ? 2 : 3);
    }
  });

  it("retains the first two regular Level 15 entries and pays from position three", async function () {
    const { genesis, alice, bob, carol, protocol } = await fixture();
    for (const member of [alice, bob, carol]) await protocol.connect(member).register(genesis.address);

    // Seed only the prerequisite levels so this test can isolate Level 15 without building fourteen matrices.
    await setAddressUint8(protocol, "workingLevel", genesis.address, 14);
    for (const member of [alice, bob, carol]) {
      await setAddressUint8(protocol, "workingLevel", member.address, 13);
      await setAddressUint8Uint8(protocol, "matrixFilled", member.address, 14, 28);
    }

    const before = await pool(protocol, genesis.address, WORKING);
    await protocol.syncWorkingUpgrade(alice.address);
    await protocol.syncWorkingUpgrade(bob.address);
    expect(await protocol.workingPositionsFilled(genesis.address, 15)).to.equal(2n);
    expect(await pool(protocol, genesis.address, WORKING)).to.equal(before);

    await protocol.syncWorkingUpgrade(carol.address);
    expect(await protocol.workingPositionsFilled(genesis.address, 15)).to.equal(3n);
    expect((await pool(protocol, genesis.address, WORKING)) - before).to.equal(98_304_000_000n);
  });

  it("spills Level 2 upward and uses the root as the final 80% overflow recipient", async function () {
    const { genesis, alice, bob, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    await protocol.connect(bob).register(genesis.address);
    const directs = await addMembers(protocol, token, alice.address, 8);
    for (const direct of directs.slice(0, 4)) await addMembers(protocol, token, direct.address, 2);
    expect(await protocol.workingLevel(alice.address)).to.equal(2);
    expect(await protocol.workingPositionsFilled(alice.address, 2)).to.equal(4n);
    expect(await pool(protocol, alice.address, WORKING)).to.equal(24_000_000n);
    expect(await protocol.matrixFilled(genesis.address, 2)).to.equal(1);

    // The next three entries spill upward and finish genesis's remaining Level-2 capacity.
    for (const spill of directs.slice(4, 7)) await addMembers(protocol, token, spill.address, 2);
    expect(await protocol.workingPositionsFilled(alice.address, 2)).to.equal(4n);
    expect(await protocol.workingPositionsFilled(genesis.address, 2)).to.equal(4n);

    // With both Alice and genesis full, the next entry is an overflow under genesis. Genesis receives
    // only the standard 80% member share (12 USDT); the missing upline shares stay in the reserve.
    const rootIncome = await pool(protocol, genesis.address, WORKING);
    await addMembers(protocol, token, directs[7].address, 2);
    expect(await protocol.workingPositionsFilled(alice.address, 2)).to.equal(4n);
    expect(await protocol.workingPositionsFilled(genesis.address, 2)).to.equal(5n);
    expect((await pool(protocol, genesis.address, WORKING)) - rootIncome).to.equal(12_000_000n);
    expect(await protocol.workingLevel(alice.address)).to.equal(2);
  });

  it("funds Single-Leg from 9 USDT and Non-Working from 5 USDT of every ticket", async function () {
    const { genesis, protocol, token } = await fixture();
    await addMembers(protocol, token, genesis.address, 10);
    // Level 1 (10 after you, 1 direct): 6 USDT. Single-Leg and Non-Working are independent.
    expect(await protocol.singleLegLevel(genesis.address)).to.equal(1);
    expect(await pool(protocol, genesis.address, SINGLE)).to.equal(6_000_000n);
    expect(await protocol.singleLegReserve()).to.be.greaterThan(0n);
    // Level 2 waits for 30 more positions after the 10 for Level 1.
    await addMembers(protocol, token, genesis.address, 29);
    expect(await protocol.singleLegLevel(genesis.address)).to.equal(1);
    await addMembers(protocol, token, genesis.address, 1); // 40th position after genesis
    expect(await protocol.singleLegLevel(genesis.address)).to.equal(2);
    expect(await pool(protocol, genesis.address, SINGLE)).to.equal(21_000_000n); // 6 + 15
    // Backed Single-Leg income is paid as it is earned from the shared pool reserve.
    expect(await protocol.pendingSingleLegIncome(genesis.address)).to.equal(0);
    expect(await protocol.singleLegReserve()).to.be.greaterThan(0n);
  });

  it("pays income straight to the wallet using the 80/15/5 split", async function () {
    const { genesis, alice, bob, carol, development, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    await protocol.connect(bob).register(genesis.address);
    await expect(protocol.connect(carol).register(genesis.address))
      .to.emit(protocol, "RewardPaid").withArgs(genesis.address, 12_000_000n, 9_600_000n);
    // 24 USDT direct income (alice and carol; bob funded the upgrade) plus the backed 4 USDT Non-Working reward.
    expect(await protocol.incomeByReason(genesis.address, DIRECT)).to.equal(24_000_000n);
    expect(await protocol.incomeByReason(genesis.address, NON_WORKING)).to.equal(4_000_000n);
    expect(await protocol.withdrawable(genesis.address)).to.equal(0n);
    expect(await protocol.incomeByReason(genesis.address, DIRECT) + await protocol.incomeByReason(genesis.address, NON_WORKING)).to.equal(28_000_000n);
    expect(await token.balanceOf(genesis.address)).to.equal(22_400_000n);
    expect(await token.balanceOf(development.address)).to.equal(1_400_000n);
    // Nothing is left to claim; claim() returns without reverting or paying.
    await expect(protocol.connect(genesis).claim()).to.not.emit(protocol, "Claimed");
    const week = currentWeek((await ethers.provider.getBlock("latest"))!.timestamp);
    for (let rank = 1; rank <= 5; rank++) expect(await protocol.weeklyClubRoyalty(week, rank)).to.equal(840_000n);
    await closeCurrentWeek(protocol);
    // Only the populated 1 Star club distributes. Empty clubs carry into the open week.
    expect(await protocol.weeklyClubRoyalty(week + 1n, 1)).to.equal(0n);
    for (let rank = 2; rank <= 5; rank++) expect(await protocol.weeklyClubRoyalty(week + 1n, rank)).to.equal(840_000n);
    expect(await token.balanceOf(await protocol.getAddress())).to.be.greaterThanOrEqual(await protocol.singleLegReserve());
  });

  it("shares each club's 3% equally among the members of that club", async function () {
    const { genesis, alice, bob, carol, dave, protocol } = await fixture();
    for (const member of [alice, bob, carol, dave]) await protocol.connect(member).register(genesis.address);
    // genesis has four directs -> 2 Star; alice, bob, carol, dave -> 1 Star.
    expect(await protocol.starRank(genesis.address)).to.equal(2);
    expect(await protocol.clubMemberCount(1)).to.equal(4);
    expect(await protocol.clubMemberCount(2)).to.equal(1);

    // Every direct payment this week put 3% of its gross into each club.
    const week = currentWeek((await ethers.provider.getBlock("latest"))!.timestamp);
    const clubShare = await protocol.weeklyClubRoyalty(week, 1);
    expect(clubShare).to.be.greaterThan(0n);
    expect(await protocol.pendingClubReward(alice.address)).to.equal(0n);
    expect(await protocol.pendingClubReward(genesis.address)).to.equal(0n);
    await closeCurrentWeek(protocol);
    expect(await protocol.pendingClubReward(alice.address)).to.equal(clubShare / 4n);
    expect(await protocol.pendingClubReward(genesis.address)).to.equal(clubShare);
    expect(await protocol.withdrawable(alice.address)).to.equal(clubShare / 4n);

    // Royalty is the only income that waits: it is held until the member claims it.
    const royalty = clubShare / 4n;
    await expect(protocol.connect(alice).claim())
      .to.emit(protocol, "RewardCredited")
      .withArgs(alice.address, royalty, ethers.keccak256(ethers.toUtf8Bytes("STAR_CLUB_ROYALTY")))
      .and.to.emit(protocol, "Claimed")
      .withArgs(alice.address, royalty, anyValue, anyValue, anyValue);
    expect(await protocol.withdrawable(alice.address)).to.equal(0n);
  });

  it("gives no royalty allocation while Unranked and enters 2 Star on the fourth direct", async function () {
    const { genesis, alice, bob, carol, dave, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    await protocol.connect(bob).register(genesis.address);
    await protocol.connect(carol).register(genesis.address);
    const firstGross = await protocol.incomeByReason(genesis.address, DIRECT);
    await closeCurrentWeek(protocol);
    expect(firstGross).to.be.greaterThan(0n);
    expect(await protocol.starRank(genesis.address)).to.equal(0);
    expect(await protocol.pendingClubReward(genesis.address)).to.equal(0n);
    expect(await protocol.clubMemberCount(1)).to.equal(3); // alice, bob and carol
    await protocol.connect(dave).register(genesis.address); // fourth direct -> 2 Star
    expect(await protocol.starRank(genesis.address)).to.equal(2);
    expect(await protocol.clubMemberCount(1)).to.equal(4); // alice, bob, carol, dave
    expect(await protocol.pendingClubReward(genesis.address)).to.equal(0n);
    expect(await protocol.incomeByReason(genesis.address, DIRECT)).to.equal(36_000_000n); // alice, carol, dave
    expect(await token.balanceOf(await protocol.getAddress())).to.be.greaterThan(0n);
  });

  it("counts the team at each sponsor level and keeps the total in step", async function () {
    const { genesis, alice, bob, carol, dave, protocol } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    await protocol.connect(bob).register(alice.address);
    await protocol.connect(carol).register(alice.address);
    await protocol.connect(dave).register(bob.address);
    expect(await privateAddressUint8(protocol, "levelTeamCount", genesis.address, 1)).to.equal(1n);
    expect(await privateAddressUint8(protocol, "levelTeamCount", genesis.address, 2)).to.equal(2n);
    expect(await privateAddressUint8(protocol, "levelTeamCount", genesis.address, 3)).to.equal(1n);
    expect(await privateAddressUint8(protocol, "levelTeamCount", genesis.address, 4)).to.equal(0n);
    expect(await protocol.teamCount(genesis.address)).to.equal(4);
    expect(await privateAddressUint8(protocol, "levelTeamCount", alice.address, 1)).to.equal(2n);
    expect(await privateAddressUint8(protocol, "levelTeamCount", alice.address, 2)).to.equal(1n);
  });

  it("keeps an on-chain income ledger, withdrawal totals and referral lists", async function () {
    const { genesis, alice, bob, carol, protocol } = await fixture();
    for (const member of [alice, bob, carol]) await protocol.connect(member).register(genesis.address);
    const direct = ethers.keccak256(ethers.toUtf8Bytes("DIRECT_INCOME"));
    expect(await protocol.incomeByReason(genesis.address, direct)).to.equal(24_000_000n);
    // Paid income is included in the lifetime and gross-withdrawn ledgers.
    expect(await protocol.incomeByReason(genesis.address, direct) + await protocol.incomeByReason(genesis.address, NON_WORKING)).to.equal(28_000_000n);
    expect(await protocol.getDirectReferrals(genesis.address, 0, 10)).to.deep.equal([alice.address, bob.address, carol.address]);
    expect(await protocol.getDirectReferrals(genesis.address, 1, 1)).to.deep.equal([bob.address]);
  });

  it("does not apply Royalty Club rank as a pool-income cap", async function () {
    const { protocol } = await fixture();
    expect(await protocol.SUPERSTAR_MIN_DIRECTS()).to.equal(5);
    expect(await protocol.DIRECT_SHARE_BPS()).to.equal(8_000);
  });

  it("counts everyone who joins after you in the global Single-Leg line", async function () {
    const { genesis, alice, bob, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address); // position 2
    await protocol.connect(bob).register(alice.address); // alice's only direct
    // 10 more join under genesis, outside alice's team: they still count for alice's Level 1.
    await addMembers(protocol, token, genesis.address, 10);
    expect(await protocol.teamCount(alice.address)).to.equal(1);
    expect(await protocol.singleLegLevel(alice.address)).to.equal(1);
    const info = await protocol.singleLegInfo(alice.address);
    expect(info.primary).to.equal(2);
    expect(info.line).to.equal(13);
    expect(await protocol.lineOwnerAt(2)).to.equal(alice.address);
  });

  it("requires 35 Level 2 positions and reinvests 9 USDT from the Main Level 3 reward", async function () {
    const { genesis, protocol, token } = await fixture();
    // Three-way breadth-first growth gives genesis and 35 positions after it enough directs for Level 2.
    await addTernaryTree(protocol, token, genesis.address, 108);
    expect(await protocol.singleLegReached(2)).to.equal(36);
    expect(await protocol.singleLegLevel(genesis.address)).to.equal(2);
    expect((await protocol.singleLegInfo(genesis.address)).reentry).to.equal(0);
    await addMembers(protocol, token, genesis.address, 1);
    expect(await protocol.singleLegLevel(genesis.address)).to.equal(2);
    await addMembers(protocol, token, genesis.address, 1);
    expect(await protocol.singleLegLevel(genesis.address)).to.equal(3);
    expect(await protocol.singleLegReached(2)).to.be.greaterThanOrEqual(36);
    expect(await protocol.singleLegReentries(genesis.address) + 1n).to.equal(2);
    expect(await protocol.singleLegReentries(genesis.address)).to.equal(1);
    const reentry = (await protocol.singleLegInfo(genesis.address)).reentry;
    expect(reentry).to.be.lessThanOrEqual((await protocol.singleLegInfo(genesis.address)).line);
    expect(await protocol.lineOwnerAt(reentry)).to.equal(genesis.address);
    const baseline = (await protocol.getParticipant(genesis.address)).directCount;
    expect((await protocol.singleLegInfo(genesis.address)).freshDirects).to.equal(0);
    await protocol.syncSingleLeg(genesis.address);
    const before = await pool(protocol, genesis.address, SINGLE);
    const outsideSponsor = await protocol.memberById(2);
    await addMembers(protocol, token, outsideSponsor, 10);
    await protocol.syncSingleLeg(genesis.address);
    expect(await protocol.pendingSingleLegIncome(genesis.address)).to.equal(0n); // Reserve growth settles it despite rank.
    // Global growth alone is insufficient: directs from before re-entry do not qualify it.
    expect((await protocol.singleLegInfo(genesis.address)).reentryLvl).to.equal(0);
    expect((await protocol.getParticipant(genesis.address)).directCount - baseline).to.equal(0);

    await addMembers(protocol, token, genesis.address, 1);
    // The first new direct after re-entry combines with the 10+ global positions to earn Level 1.
    expect((await protocol.singleLegInfo(genesis.address)).reentryLvl).to.equal(1);
    expect((await protocol.getParticipant(genesis.address)).directCount - baseline).to.equal(1);
    expect((await pool(protocol, genesis.address, SINGLE)) - before).to.be.greaterThanOrEqual(5_000_000n);
  });

  it("orders Main and R1 and settles their L6 schedules without paying an installment twice", async function () {
    const { genesis, alice, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    for (let level = 1; level <= 3; level++) await setUint8Uint64(protocol, "lineCursor", level, 1_000n);

    // Each basket consumes its own five-direct sequence. The fifth direct pays only that basket's L3.
    for (let completedPosition = 0; completedPosition < 2; completedPosition++) {
      await addMembers(protocol, token, alice.address, 3);
      await addMembers(protocol, token, alice.address, 1);
      const beforeLevel3 = await pool(protocol, alice.address, SINGLE);
      const retainedBefore = await getUint256(protocol, "singleLegReentryConsumed");
      await addMembers(protocol, token, alice.address, 1);

      const afterLevel3 = await pool(protocol, alice.address, SINGLE);
      expect(afterLevel3 - beforeLevel3).to.equal(completedPosition === 0 ? 26_000_000n : 25_000_000n);
      expect(await getUint256(protocol, "singleLegReentryConsumed")).to.equal(retainedBefore + 9_000_000n);
      expect(await protocol.singleLegReentries(alice.address)).to.equal(1n);
      expect((await protocol.singleLegInfo(alice.address)).reentryLvl).to.equal(completedPosition === 0 ? 0n : 3n);
    }

    const r1 = (await protocol.singleLegInfo(alice.address)).reentry;
    const order = await protocol.singleLegQualificationIndex(3, r1);
    await setUint8Uint64(protocol, "singleLegReached", 3, order + 120n);
    await addMembers(protocol, token, alice.address, 3);
    expect(await protocol.singleLegLevel(alice.address)).to.equal(4n);
    expect((await protocol.singleLegInfo(alice.address)).reentryLvl).to.equal(3n);
    await addMembers(protocol, token, alice.address, 3);
    expect((await protocol.singleLegInfo(alice.address)).reentryLvl).to.equal(4n);
    expect(await protocol.singleLegReentries(alice.address)).to.equal(1n);

    const topUp = 10_000_000_000n;
    await token.mint(await protocol.getAddress(), topUp);
    await setUint256(protocol, "singleLegReserve", topUp);
    const level4Order = await protocol.singleLegQualificationIndex(4, r1);
    await setUint8Uint64(protocol, "singleLegReached", 4, level4Order + 750n);
    await addMembers(protocol, token, alice.address, 8);
    expect((await protocol.singleLegInfo(alice.address)).reentryLvl).to.equal(5n);

    const level5Order = await protocol.singleLegQualificationIndex(5, r1);
    await setUint8Uint64(protocol, "singleLegReached", 5, level5Order + 1_799n);
    await addMembers(protocol, token, alice.address, 8);
    expect(await protocol.singleLegLevel(alice.address)).to.equal(6n);
    expect((await protocol.singleLegInfo(alice.address)).reentryLvl).to.equal(5n);
    const beforeLevel6 = await pool(protocol, alice.address, SINGLE);
    await setUint8Uint64(protocol, "singleLegReached", 5, level5Order + 1_800n);
    await protocol.syncSingleLeg(alice.address);
    expect((await protocol.singleLegInfo(alice.address)).reentryLvl).to.equal(6n);
    expect(await pool(protocol, alice.address, SINGLE)).to.equal(beforeLevel6);

    await ethers.provider.send("evm_increaseTime", [86_400]);
    await protocol.syncSingleLeg(alice.address);
    expect(await pool(protocol, alice.address, SINGLE)).to.equal(beforeLevel6 + 20_000_000n);
    await protocol.syncSingleLeg(alice.address);
    expect(await pool(protocol, alice.address, SINGLE)).to.equal(beforeLevel6 + 20_000_000n);

    await ethers.provider.send("evm_increaseTime", [60 * 86_400]);
    await protocol.syncSingleLeg(alice.address);
    expect(await pool(protocol, alice.address, SINGLE)).to.equal(beforeLevel6 + 1_000_000_000n);
    await protocol.syncSingleLeg(alice.address);
    expect(await pool(protocol, alice.address, SINGLE)).to.equal(beforeLevel6 + 1_000_000_000n);
  });

  it("flushes Level 3 upline shares to the root when the uplines are still behind", async function () {
    const { genesis, alice, bob, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address); // Alice has only one direct after Bob joins.
    await protocol.connect(bob).register(alice.address);

    for (let level = 1; level <= 3; level++) await setUint8Uint64(protocol, "lineCursor", level, 1_000n);
    await addMembers(protocol, token, bob.address, 3);
    expect(await protocol.singleLegLevel(bob.address)).to.equal(2);
    expect(await protocol.singleLegLevel(alice.address)).to.be.lessThan(3);
    expect(await protocol.singleLegLevel(genesis.address)).to.be.lessThan(3);
    const rootBefore = await protocol.incomeByReason(genesis.address, SINGLE);
    await addMembers(protocol, token, bob.address, 1);
    expect(await protocol.singleLegLevel(bob.address)).to.equal(2);
    await addMembers(protocol, token, bob.address, 1);
    expect(await protocol.singleLegLevel(bob.address)).to.equal(3);
    expect((await protocol.incomeByReason(genesis.address, SINGLE)) - rootBefore).to.equal(3_300_000n);
    expect(await protocol.singleLegLevel(alice.address)).to.be.lessThan(3);
    // The registration already processed the advancement. A later sync cannot recreate either flushed share.
    const flushedAfter = await protocol.incomeByReason(genesis.address, SINGLE);
    await protocol.syncSingleLeg(bob.address);
    expect(await protocol.incomeByReason(genesis.address, SINGLE)).to.equal(flushedAfter);
  });

  it("fills Non-Working first come, first served across the whole platform", async function () {
    const { genesis, alice, bob, protocol, token } = await fixture();
    // Genesis waits first in the Level 1 queue; each new member fills the front member, whoever referred them.
    await protocol.connect(alice).register(genesis.address);
    expect(await protocol.matrixFilled(genesis.address, 17)).to.equal(1); // Non-Working Level 1 key = 1 + 16
    const [a1] = await addMembers(protocol, token, alice.address, 1);
    // a1 was referred by alice, but genesis is first in line: genesis completes Level 1 (80% of 5 = 4 USDT).
    expect(await protocol.nonWorkingLevel(genesis.address)).to.equal(1);
    expect(await pool(protocol, genesis.address, NON_WORKING)).to.equal(4_000_000n);
    expect(await protocol.matrixFilled(alice.address, 17)).to.equal(0);
    expect(await protocol.singleLegLevel(genesis.address)).to.equal(0); // Single-Leg is unrelated
    // bob (referred by genesis) now fills alice, who is next in line.
    await protocol.connect(bob).register(genesis.address);
    expect(await protocol.matrixFilled(alice.address, 17)).to.equal(1);
    await addMembers(protocol, token, a1.address, 1);
    // alice completes Level 1; her 5 USDT upgrade fills genesis, first in the Level 2 queue.
    expect(await protocol.nonWorkingLevel(alice.address)).to.equal(1);
    expect(await protocol.matrixFilled(genesis.address, 18)).to.equal(1);
    expect(await protocol.singleLegReserve()).to.be.greaterThan(0n);
  });

  it("holds Non-Working Level 3+ income until its personal-direct requirement is met", async function () {
    const { genesis, alice, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);

    // Grow the global queues without giving Alice a direct.
    for (let i = 0; i < 140 && await protocol.nonWorkingLevel(alice.address) < 3; i++) {
      await addMembers(protocol, token, genesis.address, 1);
    }
    expect(await protocol.nonWorkingLevel(alice.address)).to.equal(3);
    expect((await protocol.getParticipant(alice.address)).directCount).to.equal(0);
    // Unlocked income was paid as it arrived; the 32 USDT of Level 3 income waits for one direct.
    expect(await protocol.pendingNonWorkingWithdrawable(alice.address)).to.equal(0n);
    expect(await protocol.pendingNonWorkingPoolIncome(alice.address)).to.equal(32_000_000n);
    const paidBefore = await protocol.incomeByReason(alice.address, NON_WORKING);
    const walletBefore = await token.balanceOf(alice.address);

    // Her first direct unlocks it, and it is paid to her wallet in that same registration.
    await addMembers(protocol, token, alice.address, 1);
    expect(await protocol.pendingNonWorkingPoolIncome(alice.address)).to.equal(0);
    expect((await protocol.incomeByReason(alice.address, NON_WORKING)) - paidBefore).to.be.greaterThanOrEqual(32_000_000n);
    expect((await token.balanceOf(alice.address)) - walletBefore).to.be.greaterThanOrEqual(32_000_000n * 80n / 100n);
  });

  it("keeps every queued Working and Non-Working payout backed by its reserve", async function () {
    const { genesis, protocol, token } = await fixture();
    const members: string[] = [genesis.address];
    let seed = 7;
    for (let i = 0; i < 60; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      const sponsor = members[seed % Math.min(members.length, 12)]; // dense early tree, like real growth
      const [member] = await addMembers(protocol, token, sponsor, 1);
      members.push(member.address);
    }
    let working = 0n;
    let nonWorking = 0n;
    let single = 0n;
    for (const member of members) {
      single += await protocol.pendingSingleLegIncome(member);
      working += await protocol.pendingWorkingPoolIncome(member);
      nonWorking += await protocol.pendingNonWorkingPoolIncome(member);
    }
    // Self-funding: everything still queued is covered by its reserve, and paid income has already left.
    // Random growth completes many Non-Working levels. Structured Working placements are covered above.
    expect(await totalIncome(protocol, NON_WORKING)).to.be.greaterThan(0n);
    expect(await protocol.singleLegReserve()).to.be.greaterThanOrEqual(single + working + nonWorking);
    // The contract still holds every reserve and every unpaid liability.
    expect(await token.balanceOf(await protocol.getAddress())).to.be.greaterThanOrEqual(await protocol.singleLegReserve());
  });

  /** Registers `count` members as a breadth-first binary tree under `root` (each member gets 2 directs). */
  async function addBinaryTree(protocol: any, token: any, root: string, count: number) {
    const members = [root];
    for (let i = 0; i < count; i++) members.push((await addMembers(protocol, token, members[Math.floor(i / 2)], 1))[0].address);
    return members;
  }

  /** Registers `count` members as a breadth-first three-way tree (each early member gets 3 directs). */
  async function addTernaryTree(protocol: any, token: any, root: string, count: number) {
    const members = [root];
    for (let i = 0; i < count; i++) members.push((await addMembers(protocol, token, members[Math.floor(i / 3)], 1))[0].address);
    return members;
  }

  it("shares the Weekly Superstar fund equally among everyone with five directs", async function () {
    const { genesis, alice, protocol, token } = await fixture();
    const week = currentWeek((await ethers.provider.getBlock("latest"))!.timestamp);
    await protocol.connect(alice).register(genesis.address);
    await addMembers(protocol, token, genesis.address, 5);
    await addMembers(protocol, token, alice.address, 5);
    expect(await protocol.superstarReserve()).to.equal(11_000_000n);
    expect((await protocol.weeklyCompetition(week)).winningDirects).to.equal(2n); // still tracked
    await ethers.provider.send("evm_increaseTime", [WEEK]);
    await ethers.provider.send("evm_mine", []);
    await expect(protocol.closeWeek(week)).to.emit(protocol, "WeekClosed").withArgs(week, ethers.ZeroAddress, 11_000_000n);
    expect(await protocol.superstarReserve()).to.equal(0n);
    for (const member of [genesis, alice]) {
      await protocol.connect(member).claimWeeklySuperstar(week);
      expect(await protocol.incomeByReason(member.address, reason("WEEKLY_SUPERSTAR"))).to.equal(5_500_000n);
      await expect(protocol.connect(member).claimWeeklySuperstar(week)).to.be.revertedWithCustomError(protocol, "SuperstarNotClaimable");
    }
    await expect(protocol.closeWeek(week)).to.be.revertedWithCustomError(protocol, "WeekAlreadyClosed");
  });

  it("closes the weekly cycle on Sunday at 11:59 AM IST", async function () {
    const { protocol } = await fixture();
    const latest = (await ethers.provider.getBlock("latest"))!.timestamp;
    const week = currentWeek(latest);
    const boundary = Number((week + 1n) * BigInt(WEEK) - BigInt(WEEK_SHIFT));
    const boundaryDate = new Date(boundary * 1_000);
    expect(boundaryDate.getUTCDay()).to.equal(0);
    expect(boundaryDate.getUTCHours()).to.equal(6);
    expect(boundaryDate.getUTCMinutes()).to.equal(29);

    await ethers.provider.send("evm_setNextBlockTimestamp", [boundary - 1]);
    await expect(protocol.closeWeek(week)).to.be.revertedWithCustomError(protocol, "WeekNotFinished");
    await ethers.provider.send("evm_setNextBlockTimestamp", [boundary]);
    await expect(protocol.closeWeek(week)).to.emit(protocol, "WeekClosed");
  });

  it("retains the executed royalty-reallocation storage slot for upgrade compatibility", async function () {
    expect(await storageSlot("approvedRoyaltyReallocationCompleted")).to.be.greaterThan(0n);
    expect(await storageSlot("singleLegScheduler")).to.equal(
      (await storageSlot("approvedRoyaltyReallocationCompleted")) + 1n,
    );
  });

  it("rejects invalid registrations and insufficient allowance", async function () {
    const { genesis, alice, bob, carol, protocol, token } = await fixture();
    await protocol.connect(alice).register(genesis.address);
    await expect(protocol.connect(alice).register(genesis.address)).to.be.revertedWithCustomError(protocol, "AlreadyRegistered");
    await expect(protocol.connect(genesis).registerFor(alice.address)).to.be.revertedWithCustomError(protocol, "AlreadyRegistered");
    await expect(protocol.connect(alice).registerFor(ethers.ZeroAddress)).to.be.revertedWithCustomError(protocol, "ZeroAddress");
    await expect(protocol.connect(bob).registerFor(carol.address)).to.be.revertedWithCustomError(protocol, "SponsorNotRegistered");
    await expect(protocol.connect(bob).register(bob.address)).to.be.revertedWithCustomError(protocol, "SelfSponsorship");
    await expect(protocol.connect(bob).register(ethers.Wallet.createRandom().address))
      .to.be.revertedWithCustomError(protocol, "SponsorNotRegistered");
    await token.connect(bob).approve(await protocol.getAddress(), 24_000_000n);
    await expect(protocol.connect(bob).register(genesis.address)).to.be.reverted;
    expect((await protocol.getParticipant(bob.address)).id).to.equal(0);
  });

  it("rejects fee-on-transfer tokens without partial state", async function () {
    const [genesis, alice, development] = await ethers.getSigners();
    const token = await ethers.deployContract("MockFeeToken");
    const factory = await ethers.getContractFactory("OpenProtocolParticipation");
    const protocol = await upgrades.deployProxy(factory, [
      await token.getAddress(), development.address, genesis.address,
    ], { initializer: "initialize", kind: "uups" });
    await token.mint(alice.address, 30_000_000n);
    await token.connect(alice).approve(await protocol.getAddress(), 30_000_000n);
    await expect(protocol.connect(alice).register(genesis.address))
      .to.be.revertedWithCustomError(protocol, "IncorrectTokenReceipt");
    expect((await protocol.getParticipant(alice.address)).id).to.equal(0);
  });

  it("allows only the owner to upgrade while preserving proxy state", async function () {
    const { genesis, alice, protocol } = await fixture();
    const proxyAddress = await protocol.getAddress();
    const v2 = await ethers.getContractFactory("OpenProtocolParticipationV2");
    await expect(upgrades.upgradeProxy(proxyAddress, v2.connect(alice), { kind: "uups" })).to.be.reverted;
    const upgraded = await upgrades.upgradeProxy(proxyAddress, v2.connect(genesis), { kind: "uups" });
    expect(await upgraded.getAddress()).to.equal(proxyAddress);
    expect(await upgraded.memberCount()).to.equal(1);
    expect(await upgraded.owner()).to.equal(genesis.address);
  });
});

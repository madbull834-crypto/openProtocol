// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {ReentrancyGuardUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";

/// @notice Open Protocol participation contract. Income is paid straight to the member's wallet as it is
/// earned; only star-club and five-star royalty is held for claim(). Assumptions are documented in REQUIREMENTS.md.
contract OpenProtocolParticipation is Initializable, OwnableUpgradeable, UUPSUpgradeable, ReentrancyGuardUpgradeable {
    using SafeERC20 for IERC20;
    uint256 private constant BPS = 10_000;
    uint256 private constant ACC = 1e24;
    uint256 private constant WEEK = 7 days;
    /// @dev Shifts the Unix week boundary from Thursday 00:00 UTC to Sunday 06:29 UTC (11:59 IST).
    /// Adding rather than subtracting the shift preserves the active bucket when upgrading Thu–Sat.
    uint256 private constant WEEK_SHIFT = 3 days + 17 hours + 31 minutes;
    uint8 private constant MAX_UPLINE = 10;
    uint8 private constant MAX_WORKING_UPLINE = 9;
    /// @dev Working Pool table levels 1–15 (team 2–30), per the published programme.
    uint8 private constant MAX_WORKING_LEVEL = 15;
    /// @notice Share of every withdrawal that funds the 1–5 Star royalty clubs.
    uint256 public constant ROYALTY_BPS = 1_500;
    /// @notice Share of every withdrawal sent to the development fund.
    uint256 public constant DEVELOPMENT_BPS = 500;
    /// @notice Each of the five star clubs receives an equal 3% of every withdrawal.
    uint256 private constant CLUB_SHARE_BPS = 300;
    uint8 private constant STAR_CLUBS = 5;
    /// @notice Sponsor's share of the 15 USDT Working allocation for each direct after activation.
    uint256 public constant DIRECT_SHARE_BPS = 8_000;
    /// @notice Directs needed before direct and upline income is paid.
    uint64 private constant ACTIVATION_DIRECTS = 2;
    /// @notice Working Level 1 (team 2, ID 15): the 1st direct pays the sponsor 12 USDT and the uplines 3 USDT;
    /// this direct's whole 15 USDT is the sponsor's auto-upgrade into Level 2. Every later direct pays 12 + 3 again.
    uint64 private constant UPGRADE_DIRECT = 2;
    /// @notice Working Levels 2–14 fund the next level with their first two entries; Level 15 retains its
    /// first two entries in the shared reserve. A level completes only when its full 2×level capacity fills.
    uint8 private constant WORKING_UPGRADE_POSITIONS = 2;
    /// @notice Weekly directs needed to win the Superstar fund.
    uint64 public constant SUPERSTAR_MIN_DIRECTS = 5;
    /// @notice Directs added per star club to claim its royalty: 2 Star 4, 3 Star 8, 4 Star 12, 5 Star 16.
    uint64 private constant CLUB_CLAIM_DIRECTS_STEP = 4;
    bytes32 private constant STAR_CLUB_ROYALTY = keccak256("STAR_CLUB_ROYALTY");
    bytes32 private constant FIVE_STAR_ROYALTY = keccak256("FIVE_STAR_ROYALTY");

    struct Participant { uint64 id; uint64 directCount; address sponsor; uint64 joinedAt; }
    struct WeeklyCompetition { address leader; uint64 winningDirects; bool closed; }
    struct ReentryCycleData { uint64 position; uint64 baseline; uint8 level; }

    error ZeroAddress();
    error AlreadyRegistered(address account);
    error SponsorNotRegistered(address sponsor);
    error SelfSponsorship();
    error IncorrectTokenReceipt(address recipient, uint256 expected, uint256 received);
    error NothingToClaim();
    error WeekNotFinished(uint256 week);
    error WeekAlreadyClosed(uint256 week);
    error SuperstarNotClaimable();

    IERC20 public paymentToken;
    address internal workingPool; // retired external destination; slot retained for upgrade-safe storage layout
    address internal nonWorkingPool; // retired external destination; slot retained for upgrade-safe storage layout
    address internal fiveStarClub; // retired external destination; slot retained for upgrade-safe storage layout
    address internal developmentFund;
    uint256 public ticketPrice;
    uint256 internal tokenUnit;
    uint256 public workingAllocation;
    uint256 internal nonWorkingAllocation;
    uint256 internal clubAllocation;

    uint64 public memberCount;
    uint64 internal matrixCursor; // retired: Global Matrix placement (kept for storage layout)
    uint64 internal fiveStarCount;
    uint256 public totalParticipated;
    uint256 internal totalWorkingAllocated;
    uint256 internal totalNonWorkingAllocated;
    uint256 internal totalClubAllocated;
    uint256 internal totalGrossRewards;
    uint256 internal totalClaimedGross;
    uint256 internal workingReserve; // retired into the shared reserve; storage retained
    uint256 public singleLegReserve;
    uint256 internal nonWorkingReserve; // retired into the shared reserve; storage retained
    uint256 internal pendingNonWorkingRedirect; // retired
    uint256 public superstarReserve;
    uint256 internal fiveStarLiability;
    uint256 internal accFiveStarRewardPerMember;
    uint256 internal totalFiveStarWeight;
    uint256 internal workingAutoUpgradeConsumed;
    uint256 internal nonWorkingAutoUpgradeConsumed;

    mapping(address => Participant) private participants;
    mapping(uint64 => address) public memberById;
    mapping(uint64 => address) internal matrixQueue; // retired
    mapping(address => address) internal matrixParent; // retired
    mapping(address => address[2]) private matrixChildren;
    mapping(address => uint64) public teamCount;
    mapping(address => uint8) public workingLevel;
    mapping(address => uint8) public nonWorkingLevel;
    mapping(address => uint8) public starRank;
    mapping(address => uint64) internal workingReentries; // retired; storage retained
    mapping(address => uint64) internal nonWorkingReentries; // retired; storage retained
    mapping(address => uint64) internal singleLegEntries;
    mapping(address => uint64) public singleLegReentries;
    mapping(address => uint256) internal nonWorkingEntryCredit; // retired; storage retained
    mapping(address => mapping(uint8 => uint64)) internal qualifiedLevelTeamCount; // retired; storage retained
    mapping(address => uint256) internal autoUpgradeCredit;
    mapping(address => uint256) internal claimable;
    mapping(address => uint256) internal fiveStarRewardDebt;
    mapping(address => uint64) internal fiveStarWeight;
    mapping(address => uint8) public singleLegLevel;
    mapping(address => uint256) public pendingSingleLegIncome;
    mapping(address => uint256) public pendingWorkingPoolIncome;
    mapping(address => uint256) public pendingNonWorkingPoolIncome;
    /// @dev Retired in the royalty-only rank upgrade; retained for proxy storage compatibility.
    mapping(address => uint256) internal rankedPoolRewardsCredited; // retired; storage retained
    mapping(uint256 => mapping(address => uint64)) public weeklyDirects;
    mapping(uint256 => WeeklyCompetition) public weeklyCompetition;

    // ---- Appended in the star-club royalty upgrade (uses 5 gap slots). ----
    /// @notice Royalty per 1–4 Star club member, scaled by 1e24. The 5 Star club keeps its weighted accumulator.
    mapping(uint8 => uint256) internal accClubRewardPerMember;
    /// @notice Members currently enrolled in each 1–4 Star club.
    mapping(uint8 => uint64) public clubMemberCount;
    /// @notice The 1–4 Star club an account is enrolled in; 0 when not enrolled (unregistered, unsynced, or 5 Star).
    mapping(address => uint8) internal clubRank;
    mapping(address => uint256) internal clubRewardDebt;
    /// @notice Royalty owed to 1–4 Star club members and not yet credited.
    uint256 internal clubLiability;

    // ---- Appended in the per-level team upgrade (uses 2 gap slots). ----
    /// @notice Team members at each sponsor level below an account: level 1 = directs ... level 15.
    mapping(address => mapping(uint8 => uint64)) internal levelTeamCount;
    /// @notice Whether a member has been added to their uplines' level counts (set on register or by sync).
    mapping(address => bool) internal levelTeamRecorded;

    // ---- Appended in the on-chain ledger upgrade (uses 6 gap slots). ----
    /// @notice Lifetime income credited to an account, per reason code (credits from this upgrade onward).
    mapping(address => mapping(bytes32 => uint256)) public incomeByReason;
    mapping(address => mapping(bytes32 => uint64)) internal incomeCountByReason;
    /// @notice Lifetime gross amount an account has withdrawn, and how many withdrawals.
    mapping(address => uint256) private totalWithdrawnGross;
    mapping(address => uint64) internal withdrawCount;
    mapping(address => address[]) private directList;
    mapping(address => bool) internal directListed;

    // ---- Appended in the held-royalty upgrade (uses 2 gap slots). ----
    /// @notice Club royalty earned while the member has fewer directs than clubClaimDirects(rank).
    mapping(address => uint256) public heldRoyalty;
    uint256 internal heldRoyaltyLiability;

    // ---- Appended in the Non-Working entry upgrade (uses 1 gap slot). ----
    /// @notice Team members (10 levels deep) who entered the Non-Working matrix by reaching Single-Leg Level 1.
    mapping(address => uint64) internal nonWorkingTeamCount; // retired: every member now enters on joining

    // ---- Appended in the global Single-Leg line upgrade (uses 6 gap slots). ----
    /// @notice Single-Leg is one global line, first come first served. Each registration and each
    /// Level 3 re-entry adds a position; a position's team is every position after it.
    uint64 internal lineLength;
    mapping(uint64 => address) internal lineOwner;
    mapping(address => uint64) internal primaryPosition;
    mapping(address => uint64) internal reentryPosition;
    mapping(address => uint8) internal reentryLevel;
    /// @notice Per Single-Leg level: every position before this one has enough (qualified) members after it.
    mapping(uint8 => uint64) public lineCursor;

    // ---- Appended in the Working upgrade-fill upgrade (uses 1 gap slot). ----
    /// @notice Team members (15 levels deep) who have entered each Working level: everyone enters Level 1 by
    /// joining and enters Level L+1 by completing Level L. Level L (L >= 2) completes with 2×L of them.
    mapping(address => mapping(uint8 => uint64)) internal workingEnteredCount; // retired

    // ---- Appended in the 30 USDT ticket upgrade (uses 1 gap slot). ----
    /// @notice Share of every ticket paid straight into the Non-Working pool (5 USDT of 30).
    uint256 internal nonWorkingTicketAllocation;

    // ---- Appended in the self-funding matrix upgrade (uses 1 gap slot). ----
    /// @notice Entries placed toward a member's matrix completion threshold.
    /// Key = level for Working, level + 16 for Non-Working.
    mapping(address => mapping(uint8 => uint8)) public matrixFilled;

    // ---- Appended in the qualified Single-Leg upgrade (uses 2 gap slots). ----
    /// @notice Positions in the line that have reached each Single-Leg level.
    mapping(uint8 => uint64) public singleLegReached;
    /// @dev Per level L (>= 2): positions before lineCursor[L] that have reached Level L-1.
    mapping(uint8 => uint64) internal singleLegBehind;

    // ---- Appended in the global Non-Working upgrade (uses 2 gap slots). ----
    /// @notice Global first-come-first-served queue per Non-Working level: members waiting for positions.
    mapping(uint8 => mapping(uint64 => address)) internal nonWorkingQueue;
    /// @notice Per level: (head << 64) | tail of `nonWorkingQueue`. The head member receives the next entry.
    mapping(uint8 => uint128) internal nonWorkingQueueBounds;

    // Working entries received after the one-time advancement threshold.
    mapping(address => mapping(uint8 => uint64)) private workingExtraPositions;

    /// @notice Single-Leg funds reinvested in re-entry positions under the funded re-entry rule.
    uint256 internal singleLegReentryConsumed;
    bool private singleLegCursorsUpdated; // retired: the one-time cursor migration has completed

    /// @notice Withdrawal royalty accumulated for each UTC week and Star Club rank.
    mapping(uint256 => mapping(uint8 => uint256)) public weeklyClubRoyalty;
    uint256 internal weeklyClubLiability;

    // ---- Appended in the Non-Working withdrawal-direct upgrade (uses 1 gap slot). ----
    /// @notice Non-Working income grouped by the personal-direct count required before withdrawal.
    /// Level 3 requires 1 direct, increasing by one per level through Level 15 requiring 13.
    mapping(address => mapping(uint8 => uint256)) private pendingNonWorkingByDirects;

    // ---- Appended in the fresh-direct re-entry upgrade (uses 1 gap slot). ----
    /// @notice Personal-direct count when the account's Single-Leg re-entry was created.
    /// Existing directs continue to qualify the primary position, while only later directs qualify re-entry.
    mapping(address => uint64) private reentryDirectBaseline;

    // ---- Appended in the direct-payout upgrade (uses 2 gap slots). ----
    /// @dev Members whose pool income was queued or may have unlocked in this transaction; paid out at its end.
    address[] private payoutQueue;
    /// @dev Income credited in the current transaction and not yet sent to the wallet; zero between transactions.
    mapping(address => uint256) internal unpaidIncome;

    // ---- Appended in the three-cycle Single-Leg re-entry upgrade (uses 2 gap slots). ----
    /// @dev Cycles 2 and 3; cycle 1 remains in the legacy re-entry slots above.
    mapping(address => mapping(uint8 => ReentryCycleData)) private laterReentry;
    mapping(uint64 => uint8) private laterReentryCycle;

    // ---- Appended in the equal-share Weekly Superstar upgrade (uses 1 gap slot). ----
    // The per-member share uses the otherwise-unused weeklyClubRoyalty[week][0] slot.
    mapping(uint256 => mapping(address => bool)) private weeklySuperstarClaimed;
    bool private weeklySuperstarSeeded;

    // ---- Appended in the Level 3+ qualification-order upgrade (uses 2 gap slots). ----
    mapping(uint8 => mapping(uint64 => uint64)) private singleLegQualificationLine;
    mapping(uint8 => mapping(uint64 => uint64)) public singleLegQualificationIndex;

    // ---- Appended in the approved 4/5-Star royalty reallocation upgrade (uses 1 gap slot). ----
    bool private approvedRoyaltyReallocationCompleted; // retired after its one-time execution

    // ---- Appended in the sequential Single-Leg basket upgrade (uses 1 gap slot). ----
    /// @dev Bits 0–31: four uint8 basket-direct counters; 32–95: pending; bit 96: migrated.
    mapping(address => uint128) private singleLegScheduler;

    // Storage reserved for future implementations. New state must be appended here
    // and the gap reduced by the same number of slots.
    // Main and Re-entry #1 each use 64 bits: qualification timestamp above an 8-bit paid count.
    mapping(address => uint128) public singleLegLevel6Schedules;
    uint256[3] private __gap;

    event ParticipantRegistered(address indexed account, address indexed sponsor, uint64 indexed memberId, uint64 joinedAt);
    event MatrixPlaced(address indexed account, address indexed parent, uint64 position);
    event ParticipationAllocated(address indexed account, uint256 workingAmount, uint256 nonWorkingAmount, uint256 clubAmount);
    event RewardCredited(address indexed account, uint256 amount, bytes32 indexed reason);
    event RankAdvanced(address indexed account, uint8 previousRank, uint8 newRank);
    event LevelAdvanced(address indexed account, uint8 workingLevel, uint8 nonWorkingLevel);
    event Reentered(address indexed account, bool indexed working, uint64 cycle, uint256 reward);
    event WeekClosed(uint256 indexed week, address indexed winner, uint256 reward);
    event Claimed(address indexed account, uint256 gross, uint256 net, uint256 royalty, uint256 development);
    event PoolIncomeQueued(address indexed account, uint8 indexed pool, uint8 level, uint256 amount);
    event PoolIncomeSettled(address indexed account, uint256 singleLeg, uint256 working, uint256 nonWorking);
    event FiveStarWeightAdvanced(address indexed account, uint64 weight);
    event NonWorkingEntryFunded(address indexed account, uint256 amount);
    /// @notice `member` entered `level` of a matrix; `host` is the upline whose position it filled (0: none, stays in reserve).
    event LevelEntered(address indexed member, address indexed host, bool indexed working, uint8 level);
    event ClubRoyaltyDistributed(uint8 indexed rank, uint256 amount, uint64 members);
    event ClubRoyaltyCarriedForward(uint8 indexed rank, uint256 indexed fromWeek, uint256 indexed toWeek, uint256 amount);
    event ClubMembershipChanged(address indexed account, uint8 previousClub, uint8 newClub);
    /// @notice Income sent straight to the member's wallet: `net` is `gross` less the 15% royalty and 5%
    /// development share. The reasons are the RewardCredited events of the same transaction.
    event RewardPaid(address indexed account, uint256 gross, uint256 net);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(
        IERC20Metadata token_,
        address developmentFund_,
        address genesisParticipant_
    ) public initializer {
        if (address(token_) == address(0) || developmentFund_ == address(0) || genesisParticipant_ == address(0)) {
            revert ZeroAddress();
        }
        __Ownable_init(msg.sender);
        __UUPSUpgradeable_init();
        __ReentrancyGuard_init();
        uint8 decimals = token_.decimals();
        uint256 unit = 10 ** decimals;
        paymentToken = IERC20(address(token_));
        tokenUnit = unit;
        developmentFund = developmentFund_;
        workingAllocation = 15 * unit;
        nonWorkingAllocation = 9 * unit;
        clubAllocation = unit;
        ticketPrice = 30 * unit;
        nonWorkingTicketAllocation = 5 * unit;
        memberCount = 1;
        lineLength = 1;
        participants[genesisParticipant_] = Participant(1, 0, address(0), uint64(block.timestamp));
        starRank[genesisParticipant_] = 1;
        _enterNonWorking(genesisParticipant_, 1);
        _syncClub(genesisParticipant_);
        singleLegEntries[genesisParticipant_] = 1;
        memberById[1] = genesisParticipant_;
        emit ParticipantRegistered(genesisParticipant_, address(0), 1, uint64(block.timestamp));
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}

    function register(address sponsor) external nonReentrant {
        _register(msg.sender, sponsor);
        _flushPayouts();
    }

    /// @notice Registers `account` under the caller, with the caller paying and approving the ticket.
    function registerFor(address account) external nonReentrant {
        if (account == address(0)) revert ZeroAddress();
        _register(account, msg.sender);
        _flushPayouts();
    }

    function _register(address account, address sponsor) private {
        if (participants[account].id != 0) revert AlreadyRegistered(account);
        if (sponsor == account) revert SelfSponsorship();
        if (participants[sponsor].id == 0) revert SponsorNotRegistered(sponsor);
        _receiveExact(msg.sender, ticketPrice);

        uint64 newId = ++memberCount;
        participants[account] = Participant(newId, 0, sponsor, uint64(block.timestamp));
        starRank[account] = 1;
        _syncClub(account);
        singleLegEntries[account] = 1;
        _migrateSingleLegScheduler(sponsor);
        participants[sponsor].directCount++;
        singleLegScheduler[sponsor] += uint128(1) << 32;
        _queuePayout(sponsor);
        memberById[newId] = account;
        // Per-level counts first, so rank checks during team growth see this registration.
        _recordLevelTeam(account);
        _recordTeamGrowth(sponsor);
        _recordDirect(account);
        _recordWeeklyDirect(sponsor);
        primaryPosition[account] = _addToLine(account);
        _processSingleLeg(sponsor);

        totalParticipated += ticketPrice;
        totalWorkingAllocated += workingAllocation;
        totalNonWorkingAllocated += nonWorkingAllocation + nonWorkingTicketAllocation;
        totalClubAllocated += clubAllocation;
        _allocateWorking(sponsor);
        // Single-Leg, Working and Non-Working share one reserve. The legacy Working and Non-Working
        // reserve slots remain public for upgrade compatibility but stay zero after migration.
        singleLegReserve += nonWorkingAllocation + nonWorkingTicketAllocation;
        _enterNonWorking(account, 1);
        superstarReserve += clubAllocation;
        emit ParticipantRegistered(account, sponsor, newId, uint64(block.timestamp));
        emit RankAdvanced(account, 0, 1);
        emit ParticipationAllocated(account, workingAllocation, nonWorkingAllocation + nonWorkingTicketAllocation, clubAllocation);
    }

    /// @notice Withdraws held royalty and any balance credited before direct payouts. Pool income that is
    /// payable now is sent to the wallet in the same transaction.
    function claim() external nonReentrant {
        _syncClub(msg.sender);
        _settleClub(msg.sender);
        _settleFiveStar(msg.sender);
        _releaseHeldRoyalty(msg.sender);
        _queuePayout(msg.sender);
        _flushPayouts();
        uint256 gross = claimable[msg.sender];
        if (gross == 0) return;
        claimable[msg.sender] = 0;
        totalClaimedGross += gross;
        totalWithdrawnGross[msg.sender] += gross;
        withdrawCount[msg.sender]++;
        uint256 royalty = gross * ROYALTY_BPS / BPS;
        uint256 development = gross * DEVELOPMENT_BPS / BPS;
        uint256 net = gross - royalty - development;
        paymentToken.safeTransfer(msg.sender, net);
        paymentToken.safeTransfer(developmentFund, development);
        _distributeRoyalty(royalty);
        emit Claimed(msg.sender, gross, net, royalty, development);
    }

    function closeWeek(uint256 week) external {
        if (week >= _currentWeek()) revert WeekNotFinished(week);
        WeeklyCompetition storage competition = weeklyCompetition[week];
        if (competition.closed) revert WeekAlreadyClosed(week);
        competition.closed = true;
        uint256 allocated;
        uint64 eligible = competition.winningDirects;
        if (eligible != 0) {
            uint256 share = superstarReserve / eligible;
            weeklyClubRoyalty[week][0] = share;
            allocated = share * eligible;
            superstarReserve -= allocated;
        }
        _closeClubWeek(week);
        emit WeekClosed(week, address(0), allocated);
    }

    /// @notice Pays an equal share to each member who completed five directs in the week.
    function claimWeeklySuperstar(uint256 week) external nonReentrant {
        uint256 share = weeklyClubRoyalty[week][0];
        if (!weeklyCompetition[week].closed || weeklyDirects[week][msg.sender] < SUPERSTAR_MIN_DIRECTS
            || weeklySuperstarClaimed[week][msg.sender] || share == 0) {
            revert SuperstarNotClaimable();
        }
        weeklySuperstarClaimed[week][msg.sender] = true;
        _credit(msg.sender, share, keccak256("WEEKLY_SUPERSTAR"));
        _flushPayouts();
    }

    function pendingFiveStarReward(address account) public view returns (uint256) {
        if (starRank[account] != 5) return 0;
        uint256 accumulated = uint256(fiveStarWeight[account]) * accFiveStarRewardPerMember;
        uint256 debt = fiveStarRewardDebt[account];
        return accumulated > debt ? (accumulated - debt) / ACC : 0;
    }
    function pendingClubReward(address account) public view returns (uint256) {
        uint8 club = clubRank[account];
        if (club == 0) return 0;
        uint256 accumulated = accClubRewardPerMember[club];
        uint256 debt = clubRewardDebt[account];
        return accumulated > debt ? (accumulated - debt) / ACC : 0;
    }
    /// @notice Re-checks all of `account`'s Single-Leg positions and pays any pool income that is now
    /// backed and unlocked. Permissionless, so a keeper can push payouts after reserves grow.
    function syncSingleLeg(address account) external nonReentrant {
        if (participants[account].id == 0) revert SponsorNotRegistered(account);
        _migrateSingleLegScheduler(account);
        _updateRank(account);
        _processSingleLeg(account);
        _queuePayout(account);
        _flushPayouts();
    }

    /// @notice An account's primary and active re-entry position, their levels, and current line length.
    function singleLegInfo(address account) external view returns (uint64 primary, uint8 primaryLevel, uint64 reentry, uint8 reentryLvl, uint64 line, uint64 freshDirects) {
        reentry = reentryPosition[account];
        reentryLvl = reentryLevel[account];
        freshDirects = _basketDirects(uint32(singleLegScheduler[account]), reentry == 0 ? 0 : 1);
        return (_primaryOf(account), singleLegLevel[account], reentry, reentryLvl, _lineLen(), freshDirects);
    }
    function lineOwnerAt(uint64 position) public view returns (address) {
        address owner = lineOwner[position];
        return owner == address(0) ? memberById[position] : owner;
    }
    function _settlePoolRewards(address account) private {
        // Rank applies only to Royalty Club membership. Pool rewards are limited by their
        // backing reserve (and Non-Working direct gates), never by the member's rank.
        uint256 capacity = type(uint256).max;

        uint256 sharedReserve = singleLegReserve;
        uint256 singleAmount = _takeBacked(pendingSingleLegIncome, account, capacity, sharedReserve);
        singleAmount += _takeSingleLegLevel6(account, sharedReserve - singleAmount);
        uint256 workingAmount;
        uint256 nonWorkingAmount;
        unchecked {
            // All three pools draw from the same reserve in the existing settlement order.
            sharedReserve -= singleAmount;
            if (capacity != type(uint256).max) capacity -= singleAmount;
            workingAmount = _takeBacked(pendingWorkingPoolIncome, account, capacity, sharedReserve);
            sharedReserve -= workingAmount;
            if (capacity != type(uint256).max) capacity -= workingAmount;
            nonWorkingAmount = _takeWithdrawableNonWorking(account, capacity, sharedReserve);
            sharedReserve -= nonWorkingAmount;
        }
        singleLegReserve = sharedReserve;
        uint256 total = singleAmount + workingAmount + nonWorkingAmount;
        if (total == 0) return;
        _credit(account, singleAmount, keccak256("SINGLE_LEG_INCOME"));
        _credit(account, workingAmount, keccak256("WORKING_LEVEL_INCOME"));
        _credit(account, nonWorkingAmount, keccak256("NON_WORKING_MATRIX_INCOME"));
        emit PoolIncomeSettled(account, singleAmount, workingAmount, nonWorkingAmount);
    }
    /// @notice The single source of truth for Royalty Club ranks: directs needed and the referral-tree
    /// level and members needed at that level (0 = none).
    /// 3 Star = 16 at level 2, 4 Star = 64 at level 3, 5 Star = 300 at level 4, from any of the member's
    /// directs. Club royalty accrues from rank-up and is claimable with clubClaimDirects(rank) directs.
    function _rankRule(uint8 rank) private pure returns (uint64 directs, uint8 qualifiedLevel, uint64 qualifiedCount) {
        if (rank == 1) return (0, 0, 0);
        if (rank == 2) return (4, 0, 0);
        if (rank == 3) return (0, 2, 16);
        if (rank == 4) return (0, 3, 64);
        return (0, 4, 300);
    }
    /// @notice Direct referrals of `account` in join order, paged.
    function getDirectReferrals(address account, uint256 offset, uint256 limit) external view returns (address[] memory page) {
        address[] storage list = directList[account];
        if (offset >= list.length) return page;
        uint256 end = offset + limit > list.length ? list.length : offset + limit;
        page = new address[](end - offset);
        for (uint256 i = offset; i < end; ++i) page[i - offset] = list[i];
    }
    function withdrawable(address account) external view returns (uint256) {
        if (!royaltyClaimable(account)) return claimable[account];
        return claimable[account] + pendingFiveStarReward(account) + pendingClubReward(account) + heldRoyalty[account];
    }
    /// @notice Non-Working income currently eligible to settle during `claim()`.
    function pendingNonWorkingWithdrawable(address account) public view returns (uint256 amount) {
        amount = pendingNonWorkingPoolIncome[account];
        uint64 directs = participants[account].directCount;
        // Subtract only unmet buckets. Income queued before this upgrade and Levels 1–2 remains unlocked.
        for (uint8 required = 13; required > directs; --required) {
            amount -= pendingNonWorkingByDirects[account][required];
        }
    }
    /// @notice Total directs needed to claim a star club's royalty: 0, 4, 8, 12, 16 for 1–5 Star.
    function _clubClaimDirects(uint8 rank) private pure returns (uint64) {
        return rank <= 1 ? 0 : CLUB_CLAIM_DIRECTS_STEP * (rank - 1);
    }
    /// @notice Whether the account may claim royalty from its current club; otherwise it is held.
    function royaltyClaimable(address account) public view returns (bool) {
        return participants[account].directCount >= _clubClaimDirects(starRank[account]);
    }
    function getParticipant(address account) external view returns (Participant memory) { return participants[account]; }
    function _currentWeek() private view returns (uint256) { return (block.timestamp + WEEK_SHIFT) / WEEK; }
    function _recordTeamGrowth(address account) private {
        for (uint8 depth; depth < MAX_UPLINE && account != address(0); ++depth) {
            uint64 newTeam = ++teamCount[account];
            _updateRank(account);
            _updateFiveStarWeight(account, newTeam);
            account = participants[account].sponsor;
        }
    }

    function _recordLevelTeam(address member) private {
        if (member == address(0) || levelTeamRecorded[member]) return;
        levelTeamRecorded[member] = true;
        address upline = participants[member].sponsor;
        for (uint8 level = 1; level <= MAX_WORKING_LEVEL && upline != address(0); ++level) {
            levelTeamCount[upline][level]++;
            upline = participants[upline].sponsor;
        }
    }

    /// @notice Working positions received, including positions recorded before this upgrade.
    function workingPositionsFilled(address account, uint8 level) external view returns (uint256) {
        if (level == 1) return participants[account].directCount;
        return _workingPositionsFilled(account, level);
    }

    /// @notice Completes a historical Working level after its full capacity has been recorded.
    function syncWorkingUpgrade(address account) external {
        uint8 level = workingLevel[account] + 1;
        if (level > 1 && level <= MAX_WORKING_LEVEL
            && _workingPositionsFilled(account, level) >= uint256(level) * 2) {
            _completeLevel(account, true, level);
        }
        _flushPayouts();
    }

    function _workingPositionsFilled(address account, uint8 level) private view returns (uint256) {
        return uint256(matrixFilled[account][level]) + workingExtraPositions[account][level];
    }

    /// @dev A Working entry fills the nearest sponsor ancestor who has entered the same level and whose
    /// independent 2×level matrix still has space. The traversal never leaves the member's sponsor chain.
    /// With no available upline through the root, the root accepts an overflow position and receives its
    /// normal 80% host share. The root's own entries have no upline and remain in the reserve.
    function _enterMatrix(address member, bool working, uint8 level) private {
        if (!working) return _enterNonWorking(member, level);
        address host = participants[member].sponsor;
        address root;
        uint256 capacity = uint256(level) * 2;
        while (host != address(0)) {
            root = host;
            uint256 filledBefore = _workingPositionsFilled(host, level);
            // workingLevel stores the last completed level, so completed Level L-1 means Level L was entered.
            if (uint256(workingLevel[host]) + 1 >= level && filledBefore < capacity) {
                emit LevelEntered(member, host, working, level);
                ++matrixFilled[host][level];
                uint256 filled = filledBefore + 1;
                // Every level reserves its first two entries. At Level 15 those funds remain in the shared
                // contract reserve because there is no next-level ID; positions 3 onward pay normally.
                if (filled > WORKING_UPGRADE_POSITIONS) {
                    _queueTableDistribution(host, _workingIdAmount(level) * tokenUnit, true, level);
                }
                if (filled == capacity && workingLevel[host] < level) _completeLevel(host, true, level);
                return;
            }
            host = participants[host].sponsor;
        }
        emit LevelEntered(member, root, working, level);
        if (root != address(0)) {
            ++workingExtraPositions[root][level];
            _queueTableDistribution(root, _workingIdAmount(level) * tokenUnit, true, level);
        }
    }

    /// @dev Non-Working is first come, first served across the whole platform: an entry into `level` fills
    /// the member at the front of that level's queue (whoever referred them), then joins the back of it.
    /// A full matrix pays out and its owner leaves the queue; with an empty queue the entry stays in the reserve.
    function _enterNonWorking(address member, uint8 level) private {
        uint128 bounds = nonWorkingQueueBounds[level];
        uint64 head = uint64(bounds >> 64);
        uint64 tail = uint64(bounds);
        address host;
        if (head < tail) {
            host = nonWorkingQueue[level][head];
            if (++matrixFilled[host][level + 16] == level * 2) ++head;
        }
        nonWorkingQueue[level][tail] = member;
        nonWorkingQueueBounds[level] = (uint128(head) << 64) | (tail + 1);
        emit LevelEntered(member, host, false, level);
        if (host != address(0) && matrixFilled[host][level + 16] == level * 2) _completeLevel(host, false, level);
    }

    /// @dev Completion advances the member once. Working distributions are queued per paying position;
    /// Non-Working distributions are queued from the full matrix's turnover less the upgrade.
    function _completeLevel(address account, bool working, uint8 level) private {
        if (working) {
            workingLevel[account] = level;
            if (level > 1 && level < MAX_WORKING_LEVEL) {
                workingAutoUpgradeConsumed += _workingIdAmount(level + 1) * tokenUnit;
            }
        } else {
            nonWorkingLevel[account] = level;
            _queueNonWorkingLevel(account, level);
        }
        emit LevelAdvanced(account, workingLevel[account], nonWorkingLevel[account]);
        if (level < MAX_WORKING_LEVEL) _enterMatrix(account, working, level + 1);
    }

    function _recordDirect(address member) private {
        if (member == address(0) || directListed[member]) return;
        directListed[member] = true;
        address sponsor = participants[member].sponsor;
        if (sponsor != address(0)) directList[sponsor].push(member);
    }

    function _updateRank(address account) private {
        uint64 directs = participants[account].directCount;
        uint8 next = participants[account].id == 0 ? 0 : directs == 0 ? 1 : 0;
        if (directs >= 4) {
            for (uint8 rank = 5; rank >= 2; --rank) {
                (uint64 needDirects, uint8 level, uint64 needTeam) = _rankRule(rank);
                if (directs >= needDirects && (level == 0 || levelTeamCount[account][level] >= needTeam)) {
                    next = rank;
                    break;
                }
            }
        }
        uint8 previous = starRank[account];
        if (next == previous) return;
        _queuePayout(account);
        // Settle royalty earned in the old club under the old rank's claim rule, then move clubs.
        _settleClub(account);
        starRank[account] = next;
        _syncClub(account);
        if (next == 5) {
            fiveStarWeight[account] = 1;
            totalFiveStarWeight++;
            fiveStarRewardDebt[account] = accFiveStarRewardPerMember;
            fiveStarCount++;
            emit FiveStarWeightAdvanced(account, 1);
        }
        emit RankAdvanced(account, previous, next);
    }

    function _allocateWorking(address sponsor) private {
        if (participants[sponsor].directCount == UPGRADE_DIRECT) {
            autoUpgradeCredit[sponsor] += workingAllocation;
            singleLegReserve += workingAllocation;
            _completeLevel(sponsor, true, 1);
            return;
        }
        uint256 directAmount = workingAllocation * 8_000 / BPS;
        _credit(sponsor, directAmount, keccak256("DIRECT_INCOME"));

        address upline = participants[sponsor].sponsor;
        uint256 allocated = directAmount;
        for (uint8 level; level < MAX_WORKING_UPLINE; ++level) {
            uint256 amount = workingAllocation * _workingUplineBps(level) / BPS;
            allocated += amount;
            if (upline != address(0) && participants[upline].directCount >= 2) {
                _credit(upline, amount, keccak256("TEN_LEVEL_UPLINE"));
            } else {
                singleLegReserve += amount;
            }
            if (upline != address(0)) upline = participants[upline].sponsor;
        }
        singleLegReserve += workingAllocation - allocated;
    }

    function _queueNonWorkingLevel(address account, uint8 level) private {
        uint256 idAmount = _nonWorkingIdAmount(level) * tokenUnit;
        uint256 turnover = uint256(level * 2) * idAmount;
        uint256 upgrade = level < 15 ? _nonWorkingIdAmount(level + 1) * tokenUnit : 0;
        nonWorkingAutoUpgradeConsumed += upgrade;
        uint256 distributable = turnover - upgrade;
        _queueTableDistribution(account, distributable, false, level);
    }

    function _queueTableDistribution(address account, uint256 amount, bool working, uint8 level) private {
        uint256 participantAmount = amount * 8_000 / BPS;
        uint256 u1Amount = amount * 1_000 / BPS;
        uint256 upperAmount = amount - participantAmount - u1Amount;
        if (working) _queueWorkingIncome(account, participantAmount);
        else _queueNonWorkingIncome(account, participantAmount, level);

        address upline = participants[account].sponsor;
        if (_eligibleUpline(upline)) {
            if (working) _queueWorkingIncome(upline, u1Amount);
            else _queueNonWorkingIncome(upline, u1Amount, level);
        }
        if (upline != address(0)) upline = participants[upline].sponsor;

        uint256 share = upperAmount / 8;
        for (uint8 i; i < 8 && upline != address(0); ++i) {
            if (_eligibleUpline(upline)) {
                if (working) _queueWorkingIncome(upline, share);
                else _queueNonWorkingIncome(upline, share, level);
            }
            upline = participants[upline].sponsor;
        }
        emit PoolIncomeQueued(account, working ? 2 : 3, level, amount);
    }

    function _lineLen() private view returns (uint64) {
        return lineLength == 0 ? memberCount : lineLength;
    }
    function _primaryOf(address account) private view returns (uint64) {
        uint64 position = primaryPosition[account];
        return position == 0 ? participants[account].id : position;
    }
    function _addToLine(address owner) private returns (uint64 position) {
        position = ++lineLength;
        lineOwner[position] = owner;
    }
    function _processSingleLeg(address owner) private {
        _processAccountPositions(owner);
        _sweepLine();
    }
    function _processAccountPositions(address account) private {
        _migrateSingleLegScheduler(account);
        // At most 20 active stages exist. Re-run after each advance because
        // queued directs may immediately belong to the next stage, but never to two stages.
        for (uint8 i; i < 20; ++i) {
            _routeSingleLegDirects(account);
            (uint8 cycle, uint8 targetLevel) = _nextSingleLegStage(account);
            if (targetLevel == 0 || !_processPosition(account, cycle, targetLevel)) break;
        }
    }
    /// @dev Levels 1–3 retain the permanent global line. Levels 4–10 use the immutable order in which
    /// positions qualified for the preceding level.
    function _sweepLine() private {
        for (uint8 level = 1; level <= 10; ++level) {
            for (;;) {
                uint64 order = _cursor(level);
                uint64 position;
                if (level > 3) {
                    if (singleLegReached[level - 1] < order + _singleLegMembers(level)) break;
                    position = singleLegQualificationLine[level - 1][order];
                    if (position == 0) break;
                } else {
                    position = order;
                    if (position > lineLength) break;
                    uint64 qualified;
                    unchecked {
                        qualified = level <= 2 ? lineLength - position
                            : singleLegReached[2] - singleLegBehind[3] - (_levelOf(position) >= 2 ? 1 : 0);
                    }
                    if (qualified < _singleLegMembers(level)) break;
                    if (level == 3 && _levelOf(position) >= 2) singleLegBehind[3]++;
                }
                lineCursor[level] = order + 1;
                _processAccountPositions(lineOwnerAt(position));
            }
        }
    }
    function _cursor(uint8 level) private view returns (uint64 position) {
        position = lineCursor[level];
        if (position == 0) position = 1;
    }
    function _levelOf(uint64 position) private view returns (uint8) {
        address owner = lineOwnerAt(position);
        if (position == _primaryOf(owner)) return singleLegLevel[owner];
        uint8 cycle = _reentryCycleOf(owner, position);
        return cycle == 1 ? reentryLevel[owner] : laterReentry[owner][cycle].level;
    }
    function _reentryCycleOf(address account, uint64 position) private view returns (uint8) {
        if (position == reentryPosition[account]) return 1;
        return laterReentryCycle[position];
    }
    function _createReentry(address account) private {
        if (reentryPosition[account] != 0) return;
        reentryPosition[account] = _addToLine(account);
        singleLegReentries[account]++;
        singleLegEntries[account]++;
    }

    /// @dev Processes exactly the active stage. Re-entry L1–L3 has no upline payout; those amounts remain
    /// in the shared reserve. Every L3 retains 9 USDT. Only Main L3 creates a re-entry.
    function _processPosition(address account, uint8 cycle, uint8 level) private returns (bool advanced) {
        uint64 position = _positionOf(account, cycle);
        if (position == 0 || !_singleLegMembersReady(position, level)) return false;
        uint128 scheduler = singleLegScheduler[account];
        if (_basketDirects(uint32(scheduler), cycle) < _singleLegDirects(level)) return false;

        uint256 ownAmount;
        uint256 u1Amount;
        uint256 u2Amount;
        if (!_singleLegRestoredPaid(scheduler, cycle, level)) {
            if (cycle != 0 && level <= 3) ownAmount = (level == 1 ? 5 : level == 2 ? 14 : 25) * tokenUnit;
            else ownAmount = _singleLegIncome(level) * tokenUnit;
            if (level == 3) {
                uint256 retained = 9 * tokenUnit;
                if (cycle == 0) ownAmount -= retained;
                singleLegReentryConsumed += retained;
            }
            if (level == 6) {
                singleLegLevel6Schedules[account] |= uint128(block.timestamp << (8 + 64 * uint256(cycle)));
            } else {
                pendingSingleLegIncome[account] += ownAmount;
            }
            _queuePayout(account);
            if (cycle == 0 || level >= 4) {
                u1Amount = _singleLegUpline(level) * tokenUnit;
                u2Amount = level <= 3 ? level * tokenUnit / 10 : u1Amount;
                address u1 = participants[account].sponsor;
                _queueSingleLegUpline(u1, level, u1Amount);
                _queueSingleLegUpline(u1 == address(0) ? address(0) : participants[u1].sponsor, level, u2Amount);
            }
        }

        _setBasketLevel(account, cycle, level);
        uint64 reached = ++singleLegReached[level];
        if (level >= 3) {
            singleLegQualificationLine[level][reached] = position;
            singleLegQualificationIndex[level][position] = reached;
        }
        if (level == 2 && position < _cursor(3)) singleLegBehind[3]++;
        if (level == 3 && cycle == 0) _createReentry(account);
        emit PoolIncomeQueued(account, 1, level, ownAmount + u1Amount + u2Amount);
        return true;
    }

    function _takeSingleLegLevel6(address account, uint256 reserve) private returns (uint256 amount) {
        uint128 schedules = singleLegLevel6Schedules[account];
        if (schedules == 0) return 0;
        uint256 installment = 10 * tokenUnit;
        uint256 available = reserve / installment;
        uint128 processed = schedules;
        for (uint256 shift; shift < 128 && available != 0; shift += 64) {
            uint64 schedule = uint64(schedules >> shift);
            uint256 start = schedule >> 8;
            if (start == 0) continue;
            uint256 matured = (block.timestamp - start) / 1 days;
            if (matured > 50) matured = 50;
            uint256 outstanding = matured - uint8(schedule);
            if (outstanding > available) outstanding = available;
            available -= outstanding;
            processed += uint128(outstanding << shift);
            amount += outstanding * installment;
        }
        if (processed != schedules) singleLegLevel6Schedules[account] = processed;
    }

    function _singleLegRestoredPaid(uint128 scheduler, uint8 cycle, uint8 level) private pure returns (bool) {
        return level <= 3 && (scheduler & uint128(1 << (97 + cycle * 3 + level - 1))) != 0;
    }

    function _positionOf(address account, uint8 cycle) private view returns (uint64) {
        return cycle == 0 ? _primaryOf(account) : reentryPosition[account];
    }
    function _basketLevel(address account, uint8 cycle) private view returns (uint8) {
        return cycle == 0 ? singleLegLevel[account] : reentryLevel[account];
    }
    function _setBasketLevel(address account, uint8 cycle, uint8 level) private {
        if (cycle == 0) singleLegLevel[account] = level;
        else reentryLevel[account] = level;
    }
    function _basketDirects(uint32 packed, uint8 cycle) private pure returns (uint8) {
        return uint8(packed >> (uint256(cycle) * 8));
    }
    function _setBasketDirects(uint32 packed, uint8 cycle, uint8 directs) private pure returns (uint32) {
        uint256 shift = uint256(cycle) * 8;
        return uint32((uint256(packed) & ~(uint256(0xff) << shift)) | (uint256(directs) << shift));
    }

    /// @dev Returns the only basket and level allowed to consume the next direct credit.
    function _nextSingleLegStage(address account) private view returns (uint8 cycle, uint8 level) {
        for (cycle = 0; cycle < 2; ++cycle) {
            uint8 completed = _basketLevel(account, cycle);
            if (completed < 3) return (cycle, completed + 1);
        }
        for (level = 4; level <= 10; ++level) {
            for (cycle = 0; cycle < 2; ++cycle) {
                if (_basketLevel(account, cycle) < level) return (cycle, level);
            }
        }
        return (type(uint8).max, 0);
    }

    /// @dev Assigns queued referrals to the current stage only. Surplus waits while a team condition is
    /// incomplete and becomes available to the next stage only after the current stage advances.
    function _routeSingleLegDirects(address account) private {
        uint128 state = singleLegScheduler[account];
        uint64 pending = uint64(state >> 32);
        if (pending == 0) return;
        (uint8 cycle, uint8 level) = _nextSingleLegStage(account);
        if (level == 0 || _positionOf(account, cycle) == 0) return;
        uint8 assigned = _basketDirects(uint32(state), cycle);
        uint8 required = uint8(_singleLegDirects(level));
        if (assigned >= required) return;
        uint64 needed = required - assigned;
        uint64 used = pending < needed ? pending : needed;
        uint32 packed = _setBasketDirects(uint32(state), cycle, assigned + uint8(used));
        singleLegScheduler[account] = (state & ~uint128(type(uint32).max))
            - (uint128(used) << 32) | uint128(packed);
    }

    /// @dev Lazy, idempotent migration. Completed levels and positions are preserved. Main receives its
    /// lifetime-direct progress; completed re-entry levels receive only their minimum completed-level credit.
    function _migrateSingleLegScheduler(address account) private {
        if (singleLegScheduler[account] >> 96 != 0) return;
        uint32 packed;
        for (uint8 cycle; cycle < 2; ++cycle) {
            uint8 level = _basketLevel(account, cycle);
            uint8 credits = level == 0 ? 0 : uint8(_singleLegDirects(level));
            if (cycle == 0 && participants[account].directCount > credits) {
                uint64 directs = participants[account].directCount;
                credits = directs > 35 ? 35 : uint8(directs);
            }
            packed = _setBasketDirects(packed, cycle, credits);
        }
        singleLegScheduler[account] = uint128(packed) | (uint128(1) << 96);
        if (singleLegLevel[account] >= 3) _createReentry(account);
    }

    function _singleLegMembersReady(uint64 position, uint8 level) private view returns (bool) {
        if (level <= 3) return position < _cursor(level);
        uint64 order = singleLegQualificationIndex[level - 1][position];
        return order != 0 && singleLegReached[level - 1] - order >= _singleLegMembers(level);
    }

    function _takeBacked(
        mapping(address => uint256) storage pending,
        address account,
        uint256 capacity,
        uint256 reserve
    ) private returns (uint256 amount) {
        amount = pending[account];
        if (amount > reserve || amount > capacity) return 0;
        delete pending[account];
    }

    function _queueWorkingIncome(address account, uint256 amount) private {
        if (amount == 0) return;
        pendingWorkingPoolIncome[account] += amount;
        _queuePayout(account);
    }

    function _queueNonWorkingIncome(address account, uint256 amount, uint8 level) private {
        if (amount == 0) return;
        pendingNonWorkingPoolIncome[account] += amount;
        _queuePayout(account);
        uint8 required = level <= 2 ? 0 : level - 2;
        if (required != 0) pendingNonWorkingByDirects[account][required] += amount;
    }

    function _takeWithdrawableNonWorking(address account, uint256 capacity, uint256 reserve)
        private returns (uint256 amount)
    {
        amount = pendingNonWorkingWithdrawable(account);
        if (amount == 0 || amount > reserve || amount > capacity) return 0;
        pendingNonWorkingPoolIncome[account] -= amount;
    }

    function _updateFiveStarWeight(address account, uint64 team) private {
        if (starRank[account] != 5 || team <= 1_000 || team % 1_000 != 0) return;
        _settleFiveStar(account);
        fiveStarWeight[account]++;
        totalFiveStarWeight++;
        fiveStarRewardDebt[account] += accFiveStarRewardPerMember;
        emit FiveStarWeightAdvanced(account, fiveStarWeight[account]);
    }

    function _eligibleUpline(address account) private view returns (bool) {
        return account != address(0) && participants[account].directCount >= 2;
    }

    /// @dev From Level 3 onward an upline earns only when already qualified at the entered level. A missing
    /// or behind upline is permanently skipped and its share goes to the immutable genesis/root wallet.
    /// Reaching the level later does not recreate or reassign the flushed entitlement.
    function _queueSingleLegUpline(address upline, uint8 level, uint256 amount) private {
        address recipient = upline;
        if (level >= 3) {
            if (upline == address(0) || singleLegLevel[upline] < level) {
                recipient = memberById[1];
            }
        } else if (!_eligibleUpline(upline)) {
            return;
        }
        pendingSingleLegIncome[recipient] += amount;
        _queuePayout(recipient);
    }

    function _workingUplineBps(uint8 level) private pure returns (uint256) {
        if (level == 0) return 1_000;
        if (level == 1) return 400;
        if (level == 2) return 200;
        return 50;
    }

    function _workingIdAmount(uint8 level) private pure returns (uint256) {
        if (level <= 2) return 15;
        return uint256(15) << (level - 2);
    }

    function _nonWorkingIdAmount(uint8 level) private pure returns (uint256) {
        if (level <= 2) return 5;
        return uint256(5) << (level - 2);
    }

    /// @dev Each table packs one 16-bit value per level, with Level 1 in the lowest bits.
    function _singleLegTableValue(uint8 level, uint256 table) private pure returns (uint16) {
        unchecked { return uint16(table >> (16 * (uint256(level) - 1))); }
    }

    /// @dev Raw qualifying entries per level, using the Hybrid Single-Leg placement ratios.
    function _singleLegMembers(uint8 level) private pure returns (uint64) {
        return _singleLegTableValue(level, 10 | (40 << 16) | (35 << 32) | (120 << 48) | (750 << 64)
            | (1_800 << 80) | (3_000 << 96) | (4_500 << 112) | (7_500 << 128) | (11_100 << 144));
    }

    /// @dev Cumulative personal-direct requirements for each Single-Leg level.
    /// A re-entry uses this same table against only the directs added after its baseline snapshot.
    function _singleLegDirects(uint8 level) private pure returns (uint64) {
        uint80 table = 1 | (3 << 8) | (5 << 16) | (8 << 24) | (12 << 32)
            | (16 << 40) | (21 << 48) | (26 << 56) | (31 << 64) | (35 << 72);
        unchecked { return uint8(table >> (8 * (uint256(level) - 1))); }
    }

    function _singleLegIncome(uint8 level) private pure returns (uint256) {
        return _singleLegTableValue(level, 6 | (15 << 16) | (35 << 32) | (50 << 48) | (150 << 64)
            | (500 << 80) | (1_500 << 96) | (3_500 << 112) | (10_000 << 128) | (15_000 << 144));
    }

    function _singleLegUpline(uint8 level) private pure returns (uint256) {
        return _singleLegTableValue(level, 1 | (2 << 16) | (3 << 32) | (5 << 48) | (10 << 64)
            | (30 << 80) | (100 << 96) | (400 << 112) | (1_000 << 128) | (2_500 << 144));
    }

    function _recordWeeklyDirect(address sponsor) private {
        uint256 week = _currentWeek();
        uint64 count = ++weeklyDirects[week][sponsor];
        WeeklyCompetition storage competition = weeklyCompetition[week];
        if (count == SUPERSTAR_MIN_DIRECTS) competition.winningDirects++;
    }
    function _settleFiveStar(address account) private {
        if (starRank[account] != 5) return;
        uint256 amount = pendingFiveStarReward(account);
        fiveStarRewardDebt[account] += amount * ACC;
        fiveStarLiability -= amount;
        _creditOrHoldRoyalty(account, amount, FIVE_STAR_ROYALTY);
    }
    /// @dev Holds each club's share until the completed UTC week is closed.
    function _distributeRoyalty(uint256 royalty) private {
        if (royalty == 0) return;
        uint256 share = royalty / STAR_CLUBS;
        uint256 week = _currentWeek();
        for (uint8 club = 1; club < STAR_CLUBS; ++club) weeklyClubRoyalty[week][club] += share;
        weeklyClubRoyalty[week][STAR_CLUBS] += royalty - share * (STAR_CLUBS - 1);
        weeklyClubLiability += royalty;
    }
    /// @dev Shares a completed week's funds using club membership at close time.
    function _closeClubWeek(uint256 week) private {
        uint256 carryWeek = _currentWeek();
        for (uint8 club = 1; club <= STAR_CLUBS; ++club) {
            uint256 amount = weeklyClubRoyalty[week][club];
            delete weeklyClubRoyalty[week][club];
            uint64 members = club == STAR_CLUBS ? fiveStarCount : clubMemberCount[club];
            if (members == 0) {
                if (amount != 0) {
                    // A week may be closed late, after one or more later weeks were already finalized.
                    // Carry into the currently open week so the funds cannot be stranded in a closed week.
                    weeklyClubRoyalty[carryWeek][club] += amount;
                    emit ClubRoyaltyCarriedForward(club, week, carryWeek, amount);
                }
                continue;
            }
            weeklyClubLiability -= amount;
            emit ClubRoyaltyDistributed(club, amount, members);
            if (club == STAR_CLUBS) {
                _distributeFiveStar(amount);
            } else {
                clubLiability += amount;
                accClubRewardPerMember[club] += amount * ACC / members;
            }
        }
    }
    /// @dev Moves an account into the 1–4 Star club matching its rank, settling any royalty earned in its previous club.
    function _syncClub(address account) private {
        if (account == address(0)) return;
        uint8 current = clubRank[account];
        uint8 target = participants[account].id == 0 ? 0 : starRank[account];
        if (target >= STAR_CLUBS) target = 0;
        if (current == target) return;
        if (current != 0) {
            _settleClub(account);
            clubMemberCount[current]--;
        }
        clubRank[account] = target;
        if (target != 0) {
            clubMemberCount[target]++;
            clubRewardDebt[account] = accClubRewardPerMember[target];
        }
        emit ClubMembershipChanged(account, current, target);
    }
    function _settleClub(address account) private {
        uint256 amount = pendingClubReward(account);
        if (amount == 0) return;
        clubRewardDebt[account] += amount * ACC;
        clubLiability -= amount;
        _creditOrHoldRoyalty(account, amount, STAR_CLUB_ROYALTY);
    }
    function _creditOrHoldRoyalty(address account, uint256 amount, bytes32 reason) private {
        if (royaltyClaimable(account)) {
            _credit(account, amount, reason);
        } else {
            heldRoyalty[account] += amount;
            heldRoyaltyLiability += amount;
        }
    }
    function _releaseHeldRoyalty(address account) private {
        uint256 amount = heldRoyalty[account];
        if (amount == 0 || !royaltyClaimable(account)) return;
        heldRoyalty[account] = 0;
        heldRoyaltyLiability -= amount;
        _credit(account, amount, STAR_CLUB_ROYALTY);
    }
    function _distributeFiveStar(uint256 amount) private {
        if (amount == 0) return;
        fiveStarLiability += amount;
        accFiveStarRewardPerMember += amount * ACC / totalFiveStarWeight;
    }
    /// @dev Royalty is held in `claimable` for claim(). Every other income is owed to the wallet and paid by
    /// _flushPayouts() before the transaction ends.
    function _credit(address account, uint256 amount, bytes32 reason) private {
        if (amount == 0) return;
        totalGrossRewards += amount;
        incomeByReason[account][reason] += amount;
        incomeCountByReason[account][reason]++;
        emit RewardCredited(account, amount, reason);
        if (reason == STAR_CLUB_ROYALTY || reason == FIVE_STAR_ROYALTY) {
            claimable[account] += amount;
        } else {
            unpaidIncome[account] += amount;
            _queuePayout(account);
        }
    }

    /// @dev Callers pass registered members only (never the zero address).
    function _queuePayout(address account) private {
        payoutQueue.push(account);
    }

    /// @dev Settles queued members' backed pool income and sends everything they are owed. Entries are only
    /// pushed by work done earlier in the same transaction, so the queue is always emptied. Each payment
    /// carries the same 15% royalty and 5% development share as a withdrawal. Duplicate entries are skipped.
    function _flushPayouts() private {
        uint256 royalty;
        uint256 development;
        while (payoutQueue.length != 0) {
            address account = payoutQueue[payoutQueue.length - 1];
            payoutQueue.pop();
            _settlePoolRewards(account);
            uint256 gross = unpaidIncome[account];
            if (gross == 0) continue;
            unpaidIncome[account] = 0;
            totalClaimedGross += gross;
            totalWithdrawnGross[account] += gross;
            uint256 fee = gross * ROYALTY_BPS / BPS;
            uint256 dev = gross * DEVELOPMENT_BPS / BPS;
            royalty += fee;
            development += dev;
            paymentToken.safeTransfer(account, gross - fee - dev);
            emit RewardPaid(account, gross, gross - fee - dev);
        }
        if (development != 0) paymentToken.safeTransfer(developmentFund, development);
        _distributeRoyalty(royalty);
    }
    function _receiveExact(address from, uint256 amount) private {
        uint256 beforeBalance = paymentToken.balanceOf(address(this));
        paymentToken.safeTransferFrom(from, address(this), amount);
        uint256 received = paymentToken.balanceOf(address(this)) - beforeBalance;
        if (received != amount) revert IncorrectTokenReceipt(address(this), amount, received);
    }
}

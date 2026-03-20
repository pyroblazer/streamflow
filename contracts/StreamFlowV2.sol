// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title StreamFlowV2
 * @notice Production DeFi streaming protocol with:
 *   - ETH + ERC20 streaming
 *   - Chainlink Automation (auto-cancel exhausted streams)
 *   - NFT-backed stream ownership (transferable positions)
 *   - Protocol fee treasury
 *   - DAO-controlled parameters via governance
 *
 * Architecture:
 *   Streams are identified by keccak256(sender, receiver, nonce, token)
 *   ETH streams use address(0) as token address
 *   ERC20 streams escrow tokens in this contract
 *   Each stream mints an NFT to the receiver (transferable receiving rights)
 */

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@chainlink/contracts/src/v0.8/automation/AutomationCompatible.sol";

contract StreamFlowV2 is
    ReentrancyGuard,
    Pausable,
    Ownable,
    ERC721,
    AutomationCompatibleInterface
{
    using SafeERC20 for IERC20;

    // ─────────────────────────────────────────────────────────────────────────
    // TYPES
    // ─────────────────────────────────────────────────────────────────────────

    enum StreamStatus { Active, Cancelled, Exhausted }

    struct Stream {
        address sender;
        address receiver;       // original receiver (NFT holder is current receiver)
        address token;          // address(0) = ETH
        uint256 flowRate;       // tokens (or wei) per second
        uint256 deposit;        // total locked (net of fee)
        uint256 startTime;
        uint256 lastWithdrawTime;
        uint256 totalWithdrawn;
        StreamStatus status;
        uint256 nftTokenId;     // NFT ID representing the receivable
    }

    // ─────────────────────────────────────────────────────────────────────────
    // STATE
    // ─────────────────────────────────────────────────────────────────────────

    /// @dev Protocol fee in basis points (100 = 1%). DAO-controlled, max 500.
    uint256 public protocolFeeBps;
    uint256 public constant MAX_FEE_BPS = 500;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    /// @dev Fee treasury address
    address public treasury;

    /// @dev Accumulated ETH fees
    uint256 public accumulatedEthFees;

    /// @dev Accumulated ERC20 fees per token
    mapping(address => uint256) public accumulatedTokenFees;

    /// @dev Nonces per sender
    mapping(address => uint256) public nonces;

    /// @dev All streams
    mapping(bytes32 => Stream) public streams;

    /// @dev Active stream IDs for Chainlink upkeep scanning
    bytes32[] public activeStreamIds;
    mapping(bytes32 => uint256) private activeStreamIndex; // 1-indexed

    /// @dev Stream lookup by NFT token ID
    mapping(uint256 => bytes32) public nftToStream;

    /// @dev Sender → stream IDs
    mapping(address => bytes32[]) public senderStreams;

    /// @dev Next NFT token ID
    uint256 private _nextTokenId;

    /// @dev Chainlink upkeep: max streams to process per call
    uint256 public upkeepBatchSize = 10;

    /// @dev Minimum deposit: multiples of flowRate seconds
    uint256 public minDepositSeconds = 3600; // 1 hour

    // ─────────────────────────────────────────────────────────────────────────
    // EVENTS
    // ─────────────────────────────────────────────────────────────────────────

    event StreamCreated(
        bytes32 indexed streamId,
        address indexed sender,
        address indexed receiver,
        address token,
        uint256 flowRate,
        uint256 deposit,
        uint256 startTime,
        uint256 nftTokenId
    );

    event StreamWithdrawn(
        bytes32 indexed streamId,
        address indexed recipient,
        address token,
        uint256 amount,
        uint256 timestamp
    );

    event StreamCancelled(
        bytes32 indexed streamId,
        address indexed cancelledBy,
        uint256 refundToSender,
        uint256 amountToReceiver,
        uint256 timestamp
    );

    event StreamAutoFinalized(bytes32 indexed streamId, uint256 timestamp);

    event TreasuryUpdated(address oldTreasury, address newTreasury);
    event ProtocolFeeUpdated(uint256 oldFee, uint256 newFee);
    event UpkeepBatchSizeUpdated(uint256 newSize);

    // ─────────────────────────────────────────────────────────────────────────
    // ERRORS
    // ─────────────────────────────────────────────────────────────────────────

    error InvalidFlowRate();
    error InsufficientDeposit();
    error StreamNotActive();
    error NotAuthorized();
    error NothingToWithdraw();
    error TransferFailed();
    error FeeTooHigh();
    error ZeroAddress();
    error SameAddress();
    error InvalidToken();

    // ─────────────────────────────────────────────────────────────────────────
    // CONSTRUCTOR
    // ─────────────────────────────────────────────────────────────────────────

    constructor(address _treasury, uint256 _feeBps)
        Ownable(msg.sender)
        ERC721("StreamFlow Position", "SFLW")
    {
        if (_treasury == address(0)) revert ZeroAddress();
        if (_feeBps > MAX_FEE_BPS) revert FeeTooHigh();
        treasury = _treasury;
        protocolFeeBps = _feeBps;
        _nextTokenId = 1;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CREATE: ETH STREAM
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Create an ETH payment stream. Mints an NFT to receiver.
     * @param receiver  Who receives the stream
     * @param flowRate  Wei per second
     */
    function createEthStream(address receiver, uint256 flowRate)
        external
        payable
        whenNotPaused
        nonReentrant
        returns (bytes32 streamId)
    {
        if (receiver == address(0)) revert ZeroAddress();
        if (receiver == msg.sender) revert SameAddress();
        if (flowRate == 0) revert InvalidFlowRate();
        if (msg.value < flowRate * minDepositSeconds) revert InsufficientDeposit();

        uint256 fee = (msg.value * protocolFeeBps) / BPS_DENOMINATOR;
        uint256 netDeposit = msg.value - fee;
        accumulatedEthFees += fee;

        streamId = _createStream(msg.sender, receiver, address(0), flowRate, netDeposit);
    }

    /**
     * @notice Create an ERC20 payment stream. Mints an NFT to receiver.
     * @param receiver  Who receives the stream
     * @param token     ERC20 token address
     * @param flowRate  Tokens per second (in token decimals)
     * @param deposit   Total token amount to lock
     */
    function createTokenStream(
        address receiver,
        address token,
        uint256 flowRate,
        uint256 deposit
    )
        external
        whenNotPaused
        nonReentrant
        returns (bytes32 streamId)
    {
        if (receiver == address(0)) revert ZeroAddress();
        if (receiver == msg.sender) revert SameAddress();
        if (token == address(0)) revert InvalidToken();
        if (flowRate == 0) revert InvalidFlowRate();
        if (deposit < flowRate * minDepositSeconds) revert InsufficientDeposit();

        uint256 fee = (deposit * protocolFeeBps) / BPS_DENOMINATOR;
        uint256 netDeposit = deposit - fee;

        // Pull tokens from sender
        IERC20(token).safeTransferFrom(msg.sender, address(this), deposit);
        accumulatedTokenFees[token] += fee;

        streamId = _createStream(msg.sender, receiver, token, flowRate, netDeposit);
    }

    function _createStream(
        address sender,
        address receiver,
        address token,
        uint256 flowRate,
        uint256 netDeposit
    ) internal returns (bytes32 streamId) {
        uint256 nonce = nonces[sender]++;
        streamId = keccak256(abi.encode(sender, receiver, token, nonce));

        uint256 nftId = _nextTokenId++;
        _mint(receiver, nftId);
        nftToStream[nftId] = streamId;

        streams[streamId] = Stream({
            sender: sender,
            receiver: receiver,
            token: token,
            flowRate: flowRate,
            deposit: netDeposit,
            startTime: block.timestamp,
            lastWithdrawTime: block.timestamp,
            totalWithdrawn: 0,
            status: StreamStatus.Active,
            nftTokenId: nftId
        });

        senderStreams[sender].push(streamId);

        // Register for Chainlink upkeep
        activeStreamIds.push(streamId);
        activeStreamIndex[streamId] = activeStreamIds.length; // 1-indexed

        emit StreamCreated(
            streamId, sender, receiver, token,
            flowRate, netDeposit, block.timestamp, nftId
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // WITHDRAW
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Withdraw accrued balance. Callable by current NFT holder.
     * @dev NFT can be transferred — new holder gets receiving rights.
     */
    function withdraw(bytes32 streamId) external nonReentrant {
        Stream storage s = streams[streamId];
        if (s.status != StreamStatus.Active) revert StreamNotActive();

        // Current NFT holder is the legitimate receiver
        address currentHolder = ownerOf(s.nftTokenId);
        if (msg.sender != currentHolder && msg.sender != s.sender) revert NotAuthorized();
        // Only NFT holder can receive funds
        if (msg.sender != currentHolder) revert NotAuthorized();

        uint256 amount = _capAccrued(s);
        if (amount == 0) revert NothingToWithdraw();

        // EFFECTS
        s.lastWithdrawTime = block.timestamp;
        s.totalWithdrawn += amount;
        if (s.totalWithdrawn >= s.deposit) s.status = StreamStatus.Exhausted;

        // INTERACTION
        _transfer(s.token, currentHolder, amount);

        emit StreamWithdrawn(streamId, currentHolder, s.token, amount, block.timestamp);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CANCEL
    // ─────────────────────────────────────────────────────────────────────────

    function cancelStream(bytes32 streamId) external nonReentrant {
        Stream storage s = streams[streamId];
        if (s.status != StreamStatus.Active) revert StreamNotActive();

        address currentHolder = ownerOf(s.nftTokenId);
        if (msg.sender != s.sender && msg.sender != currentHolder) revert NotAuthorized();

        _finalizeStream(streamId, s, msg.sender);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CHAINLINK AUTOMATION
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * @notice Chainlink Keeper check — scans active streams for exhausted ones.
     * @dev Off-chain simulation: finds streams where accrued >= remaining deposit.
     */
    function checkUpkeep(bytes calldata)
        external
        view
        override
        returns (bool upkeepNeeded, bytes memory performData)
    {
        bytes32[] memory toFinalize = new bytes32[](upkeepBatchSize);
        uint256 count = 0;

        uint256 total = activeStreamIds.length;
        for (uint256 i = 0; i < total && count < upkeepBatchSize; i++) {
            bytes32 id = activeStreamIds[i];
            Stream storage s = streams[id];

            if (s.status != StreamStatus.Active) continue;

            uint256 elapsed = block.timestamp - s.lastWithdrawTime;
            uint256 accrued = elapsed * s.flowRate;
            uint256 available = s.deposit - s.totalWithdrawn;

            // Stream is exhausted (accrued >= all remaining) or deposit fully drained
            if (accrued >= available || s.totalWithdrawn >= s.deposit) {
                toFinalize[count++] = id;
            }
        }

        if (count > 0) {
            // Trim array
            bytes32[] memory result = new bytes32[](count);
            for (uint256 i = 0; i < count; i++) result[i] = toFinalize[i];
            upkeepNeeded = true;
            performData = abi.encode(result);
        }
    }

    /**
     * @notice Chainlink Keeper execution — finalizes exhausted streams.
     */
    function performUpkeep(bytes calldata performData) external override nonReentrant {
        bytes32[] memory toFinalize = abi.decode(performData, (bytes32[]));

        for (uint256 i = 0; i < toFinalize.length; i++) {
            bytes32 id = toFinalize[i];
            Stream storage s = streams[id];

            // Re-validate (checkUpkeep data may be stale)
            if (s.status != StreamStatus.Active) continue;

            uint256 available = s.deposit - s.totalWithdrawn;
            uint256 elapsed = block.timestamp - s.lastWithdrawTime;
            uint256 accrued = elapsed * s.flowRate;

            if (accrued >= available || s.totalWithdrawn >= s.deposit) {
                _finalizeStream(id, s, address(this));
                emit StreamAutoFinalized(id, block.timestamp);
            }
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // INTERNALS
    // ─────────────────────────────────────────────────────────────────────────

    function _finalizeStream(bytes32 streamId, Stream storage s, address cancelledBy) internal {
        uint256 accrued = _capAccrued(s);
        uint256 remaining = (s.deposit - s.totalWithdrawn) - accrued;

        s.status = StreamStatus.Cancelled;
        s.lastWithdrawTime = block.timestamp;
        s.totalWithdrawn += accrued;

        address currentHolder = ownerOf(s.nftTokenId);

        if (accrued > 0) _transfer(s.token, currentHolder, accrued);
        if (remaining > 0) _transfer(s.token, s.sender, remaining);

        _removeActiveStream(streamId);

        emit StreamCancelled(streamId, cancelledBy, remaining, accrued, block.timestamp);
    }

    function _capAccrued(Stream storage s) internal view returns (uint256) {
        uint256 elapsed = block.timestamp - s.lastWithdrawTime;
        uint256 accrued = elapsed * s.flowRate;
        uint256 available = s.deposit - s.totalWithdrawn;
        return accrued > available ? available : accrued;
    }

    function _transfer(address token, address to, uint256 amount) internal {
        if (token == address(0)) {
            (bool ok,) = payable(to).call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }

    function _removeActiveStream(bytes32 streamId) internal {
        uint256 idx = activeStreamIndex[streamId];
        if (idx == 0) return; // not tracked
        uint256 lastIdx = activeStreamIds.length;
        if (idx != lastIdx) {
            bytes32 last = activeStreamIds[lastIdx - 1];
            activeStreamIds[idx - 1] = last;
            activeStreamIndex[last] = idx;
        }
        activeStreamIds.pop();
        delete activeStreamIndex[streamId];
    }

    // ─────────────────────────────────────────────────────────────────────────
    // VIEW
    // ─────────────────────────────────────────────────────────────────────────

    function getAccruedBalance(bytes32 streamId) external view returns (uint256) {
        Stream storage s = streams[streamId];
        if (s.status != StreamStatus.Active) return 0;
        return _capAccrued(s);
    }

    function getRemainingDeposit(bytes32 streamId) external view returns (uint256) {
        Stream storage s = streams[streamId];
        if (s.deposit <= s.totalWithdrawn) return 0;
        uint256 accrued = _capAccrued(s);
        uint256 remaining = s.deposit - s.totalWithdrawn;
        return accrued >= remaining ? 0 : remaining - accrued;
    }

    function timeUntilExhausted(bytes32 streamId) external view returns (uint256) {
        Stream storage s = streams[streamId];
        if (s.status != StreamStatus.Active || s.flowRate == 0) return 0;
        uint256 accrued = _capAccrued(s);
        uint256 available = s.deposit - s.totalWithdrawn;
        if (accrued >= available) return 0;
        return (available - accrued) / s.flowRate;
    }

    function getStream(bytes32 streamId) external view returns (Stream memory) {
        return streams[streamId];
    }

    function getSenderStreams(address sender) external view returns (bytes32[] memory) {
        return senderStreams[sender];
    }

    function getActiveStreamCount() external view returns (uint256) {
        return activeStreamIds.length;
    }

    function getActiveStreams(uint256 offset, uint256 limit)
        external view
        returns (bytes32[] memory result)
    {
        uint256 total = activeStreamIds.length;
        if (offset >= total) return new bytes32[](0);
        uint256 end = offset + limit > total ? total : offset + limit;
        result = new bytes32[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            result[i - offset] = activeStreamIds[i];
        }
    }

    // Protocol-wide analytics (gas-heavy, meant for off-chain calls)
    function getProtocolStats() external view returns (
        uint256 totalActiveStreams,
        uint256 ethFeesAccumulated,
        uint256 nextNftId
    ) {
        return (activeStreamIds.length, accumulatedEthFees, _nextTokenId);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ADMIN
    // ─────────────────────────────────────────────────────────────────────────

    function setProtocolFee(uint256 newFeeBps) external onlyOwner {
        if (newFeeBps > MAX_FEE_BPS) revert FeeTooHigh();
        emit ProtocolFeeUpdated(protocolFeeBps, newFeeBps);
        protocolFeeBps = newFeeBps;
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        emit TreasuryUpdated(treasury, newTreasury);
        treasury = newTreasury;
    }

    function setUpkeepBatchSize(uint256 size) external onlyOwner {
        upkeepBatchSize = size;
        emit UpkeepBatchSizeUpdated(size);
    }

    function setMinDepositSeconds(uint256 seconds_) external onlyOwner {
        minDepositSeconds = seconds_;
    }

    function withdrawEthFees() external nonReentrant {
        if (msg.sender != treasury && msg.sender != owner()) revert NotAuthorized();
        uint256 amount = accumulatedEthFees;
        accumulatedEthFees = 0;
        _transfer(address(0), treasury, amount);
    }

    function withdrawTokenFees(address token) external nonReentrant {
        if (msg.sender != treasury && msg.sender != owner()) revert NotAuthorized();
        uint256 amount = accumulatedTokenFees[token];
        accumulatedTokenFees[token] = 0;
        IERC20(token).safeTransfer(treasury, amount);
    }

    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    receive() external payable {}
}

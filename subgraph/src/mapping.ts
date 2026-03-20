import {
  BigInt,
  BigDecimal,
  Address,
  Bytes,
} from "@graphprotocol/graph-ts";

import {
  StreamCreated,
  StreamWithdrawn,
  StreamCancelled,
  StreamAutoFinalized,
} from "../generated/StreamFlowV2/StreamFlowV2";

import {
  Stream,
  Withdrawal,
  Cancellation,
  User,
  Protocol,
} from "../generated/schema";

// ─── Constants ────────────────────────────────────────────────────────────────

const PROTOCOL_ID = "global";
const WEI_PER_ETH = BigDecimal.fromString("1000000000000000000");
const SECONDS_PER_HOUR = BigInt.fromI32(3600);
const ZERO_BI = BigInt.fromI32(0);
const ZERO_BD = BigDecimal.fromString("0");
const ONE_BI = BigInt.fromI32(1);

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getOrCreateProtocol(): Protocol {
  let protocol = Protocol.load(PROTOCOL_ID);
  if (!protocol) {
    protocol = new Protocol(PROTOCOL_ID);
    protocol.totalStreams = 0;
    protocol.activeStreams = 0;
    protocol.totalVolumeWei = ZERO_BI;
    protocol.totalWithdrawnWei = ZERO_BI;
    protocol.totalFeesCollected = ZERO_BI;
    protocol.lastUpdated = ZERO_BI;
  }
  return protocol;
}

function getOrCreateUser(address: Address): User {
  const id = address.toHexString();
  let user = User.load(id);
  if (!user) {
    user = new User(id);
    user.totalSent = ZERO_BI;
    user.totalReceived = ZERO_BI;
    user.activeStreamsSent = 0;
    user.activeStreamsReceived = 0;
  }
  return user;
}

function computeFlowRatePerHour(flowRate: BigInt): BigDecimal {
  return flowRate.times(SECONDS_PER_HOUR).toBigDecimal().div(WEI_PER_ETH);
}

function computeProgress(totalWithdrawn: BigInt, deposit: BigInt): BigDecimal {
  if (deposit.equals(ZERO_BI)) return ZERO_BD;
  return totalWithdrawn.toBigDecimal()
    .times(BigDecimal.fromString("100"))
    .div(deposit.toBigDecimal());
}

// ─── Handlers ─────────────────────────────────────────────────────────────────

export function handleStreamCreated(event: StreamCreated): void {
  const streamId = event.params.streamId.toHexString();

  let stream = new Stream(streamId);
  stream.sender = event.params.sender;
  stream.receiver = event.params.receiver;
  stream.token = event.params.token;
  stream.flowRate = event.params.flowRate;
  stream.deposit = event.params.deposit;
  stream.startTime = event.params.startTime;
  stream.lastWithdrawTime = event.params.startTime;
  stream.totalWithdrawn = ZERO_BI;
  stream.status = 0;
  stream.nftTokenId = event.params.nftTokenId;

  stream.depositEth = event.params.deposit.toBigDecimal().div(WEI_PER_ETH);
  stream.flowRatePerHour = computeFlowRatePerHour(event.params.flowRate);
  stream.progressPercent = ZERO_BD;

  stream.createdAtBlock = event.block.number;
  stream.createdAtTx = event.transaction.hash;
  stream.save();

  // Update sender user
  const sender = getOrCreateUser(event.params.sender);
  sender.totalSent = sender.totalSent.plus(event.params.deposit);
  sender.activeStreamsSent = sender.activeStreamsSent + 1;
  sender.save();

  // Update receiver user
  const receiver = getOrCreateUser(event.params.receiver);
  receiver.totalReceived = receiver.totalReceived.plus(event.params.deposit);
  receiver.activeStreamsReceived = receiver.activeStreamsReceived + 1;
  receiver.save();

  // Update protocol
  const protocol = getOrCreateProtocol();
  protocol.totalStreams = protocol.totalStreams + 1;
  protocol.activeStreams = protocol.activeStreams + 1;
  protocol.totalVolumeWei = protocol.totalVolumeWei.plus(event.params.deposit);
  protocol.lastUpdated = event.block.timestamp;
  protocol.save();
}

export function handleStreamWithdrawn(event: StreamWithdrawn): void {
  const streamId = event.params.streamId.toHexString();
  const stream = Stream.load(streamId);
  if (!stream) return;

  stream.totalWithdrawn = stream.totalWithdrawn.plus(event.params.amount);
  stream.lastWithdrawTime = event.params.timestamp;
  stream.progressPercent = computeProgress(stream.totalWithdrawn, stream.deposit);
  stream.save();

  // Create withdrawal entity
  const withdrawalId = event.transaction.hash.toHexString() + "-" + event.logIndex.toString();
  const withdrawal = new Withdrawal(withdrawalId);
  withdrawal.stream = streamId;
  withdrawal.recipient = event.params.recipient;
  withdrawal.token = event.params.token;
  withdrawal.amount = event.params.amount;
  withdrawal.amountEth = event.params.amount.toBigDecimal().div(WEI_PER_ETH);
  withdrawal.timestamp = event.params.timestamp;
  withdrawal.blockNumber = event.block.number;
  withdrawal.txHash = event.transaction.hash;
  withdrawal.save();

  // Update protocol
  const protocol = getOrCreateProtocol();
  protocol.totalWithdrawnWei = protocol.totalWithdrawnWei.plus(event.params.amount);
  protocol.lastUpdated = event.block.timestamp;
  protocol.save();
}

export function handleStreamCancelled(event: StreamCancelled): void {
  const streamId = event.params.streamId.toHexString();
  const stream = Stream.load(streamId);
  if (!stream) return;

  stream.status = 1;
  stream.save();

  const cancellationId = event.transaction.hash.toHexString();
  const cancellation = new Cancellation(cancellationId);
  cancellation.stream = streamId;
  cancellation.cancelledBy = event.params.cancelledBy;
  cancellation.refundToSender = event.params.refundToSender;
  cancellation.amountToReceiver = event.params.amountToReceiver;
  cancellation.autoFinalized = false;
  cancellation.timestamp = event.params.timestamp;
  cancellation.save();

  // Update protocol
  const protocol = getOrCreateProtocol();
  if (protocol.activeStreams > 0) {
    protocol.activeStreams = protocol.activeStreams - 1;
  }
  protocol.lastUpdated = event.block.timestamp;
  protocol.save();

  // Update users
  const senderUser = getOrCreateUser(Address.fromBytes(stream.sender));
  if (senderUser.activeStreamsSent > 0) {
    senderUser.activeStreamsSent = senderUser.activeStreamsSent - 1;
  }
  senderUser.save();

  const receiverUser = getOrCreateUser(Address.fromBytes(stream.receiver));
  if (receiverUser.activeStreamsReceived > 0) {
    receiverUser.activeStreamsReceived = receiverUser.activeStreamsReceived - 1;
  }
  receiverUser.save();
}

export function handleStreamAutoFinalized(event: StreamAutoFinalized): void {
  const streamId = event.params.streamId.toHexString();
  const stream = Stream.load(streamId);
  if (!stream) return;

  stream.status = 1; // treat auto-finalized as cancelled
  stream.save();

  const cancellationId = event.transaction.hash.toHexString() + "-auto";
  const cancellation = new Cancellation(cancellationId);
  cancellation.stream = streamId;
  cancellation.cancelledBy = event.address; // contract address
  cancellation.refundToSender = ZERO_BI;
  cancellation.amountToReceiver = ZERO_BI;
  cancellation.autoFinalized = true;
  cancellation.timestamp = event.params.timestamp;
  cancellation.save();

  const protocol = getOrCreateProtocol();
  if (protocol.activeStreams > 0) {
    protocol.activeStreams = protocol.activeStreams - 1;
  }
  protocol.lastUpdated = event.block.timestamp;
  protocol.save();
}

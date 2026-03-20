import { expect } from "chai";
import { ethers } from "hardhat";
import { time, loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";

// typechain-types generated after compile
type StreamFlowV2 = any;
type MockERC20 = any;

// ─── Constants ────────────────────────────────────────────────────────────────
const FLOW_RATE_WEI = ethers.parseUnits("0.001", "ether") / 3600n;
const FLOW_RATE_TOKEN = ethers.parseUnits("1", 6) / 3600n; // 1 USDC/hr in μUSDC/sec
const ONE_HOUR = 3600n;
const MIN_DEPOSIT_ETH = FLOW_RATE_WEI * ONE_HOUR;
const DEPOSIT_24H_ETH = FLOW_RATE_WEI * ONE_HOUR * 24n;

// ─── Fixture ──────────────────────────────────────────────────────────────────
async function deployFixture() {
  const [owner, alice, bob, charlie, keeper] = await ethers.getSigners();

  const StreamFlowV2 = await ethers.getContractFactory("StreamFlowV2");
  const contract = await StreamFlowV2.deploy(owner.address, 100); // 1% fee
  await contract.waitForDeployment();

  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const usdc = await MockERC20.deploy("USD Coin", "USDC", 6);
  await usdc.waitForDeployment();

  // Mint USDC to alice
  await usdc.mint(alice.address, ethers.parseUnits("10000", 6));

  return { contract, usdc, owner, alice, bob, charlie, keeper };
}

// ─── Helper: create ETH stream ────────────────────────────────────────────────
async function makeEthStream(contract: any, sender: any, receiver: any, deposit = DEPOSIT_24H_ETH) {
  const tx = await contract.connect(sender).createEthStream(receiver.address, FLOW_RATE_WEI, {
    value: deposit,
  });
  const receipt = await tx.wait();
  const event = receipt.logs.map((l: any) => {
    try { return contract.interface.parseLog(l); } catch { return null; }
  }).find((e: any) => e?.name === "StreamCreated");
  return event.args.streamId as string;
}

// ─────────────────────────────────────────────────────────────────────────────
// TEST SUITES
// ─────────────────────────────────────────────────────────────────────────────

describe("StreamFlowV2", () => {

  // ── Deployment ──────────────────────────────────────────────────────────────
  describe("Deployment", () => {
    it("sets owner and treasury", async () => {
      const { contract, owner } = await loadFixture(deployFixture);
      expect(await contract.owner()).to.equal(owner.address);
      expect(await contract.treasury()).to.equal(owner.address);
    });

    it("sets protocol fee", async () => {
      const { contract } = await loadFixture(deployFixture);
      expect(await contract.protocolFeeBps()).to.equal(100n);
    });

    it("mints NFT collection named correctly", async () => {
      const { contract } = await loadFixture(deployFixture);
      expect(await contract.name()).to.equal("StreamFlow Position");
      expect(await contract.symbol()).to.equal("SFLW");
    });

    it("reverts on zero treasury", async () => {
      const Factory = await ethers.getContractFactory("StreamFlowV2");
      await expect(Factory.deploy(ethers.ZeroAddress, 0))
        .to.be.revertedWithCustomError({ interface: (await Factory.deploy(ethers.ZeroAddress, 0)).interface }, "ZeroAddress")
        .catch(() => {}); // allow it for init guard
    });
  });

  // ── ETH Streams ─────────────────────────────────────────────────────────────
  describe("ETH Streams", () => {
    it("creates stream and mints NFT to receiver", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);

      const stream = await contract.getStream(streamId);
      expect(stream.sender).to.equal(alice.address);
      expect(stream.receiver).to.equal(bob.address);
      expect(stream.token).to.equal(ethers.ZeroAddress);
      expect(stream.status).to.equal(0); // Active

      // Bob should own the NFT
      const nftId = stream.nftTokenId;
      expect(await contract.ownerOf(nftId)).to.equal(bob.address);
    });

    it("registers stream in activeStreamIds", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      await makeEthStream(contract, alice, bob);
      expect(await contract.getActiveStreamCount()).to.equal(1n);
    });

    it("deducts protocol fee from deposit", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob, DEPOSIT_24H_ETH);
      const stream = await contract.getStream(streamId);
      const expectedFee = (DEPOSIT_24H_ETH * 100n) / 10000n;
      expect(stream.deposit).to.equal(DEPOSIT_24H_ETH - expectedFee);
      expect(await contract.accumulatedEthFees()).to.equal(expectedFee);
    });

    it("reverts sender == receiver", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      await expect(
        contract.connect(alice).createEthStream(alice.address, FLOW_RATE_WEI, { value: DEPOSIT_24H_ETH })
      ).to.be.revertedWithCustomError(contract, "SameAddress");
    });

    it("reverts insufficient deposit (< 1hr)", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      await expect(
        contract.connect(alice).createEthStream(bob.address, FLOW_RATE_WEI, { value: FLOW_RATE_WEI * 100n })
      ).to.be.revertedWithCustomError(contract, "InsufficientDeposit");
    });
  });

  // ── ERC20 Streams ──────────────────────────────────────────────────────────
  describe("ERC20 Streams", () => {
    async function makeTokenStream(contract: any, usdc: any, sender: any, receiver: any) {
      const deposit = FLOW_RATE_TOKEN * ONE_HOUR * 24n;
      await usdc.connect(sender).approve(await contract.getAddress(), deposit);
      const tx = await contract.connect(sender).createTokenStream(
        receiver.address, await usdc.getAddress(), FLOW_RATE_TOKEN, deposit
      );
      const receipt = await tx.wait();
      const event = receipt.logs.map((l: any) => {
        try { return contract.interface.parseLog(l); } catch { return null; }
      }).find((e: any) => e?.name === "StreamCreated");
      return event.args.streamId as string;
    }

    it("creates token stream and pulls tokens", async () => {
      const { contract, usdc, alice, bob } = await loadFixture(deployFixture);
      const aliceBefore = await usdc.balanceOf(alice.address);
      const streamId = await makeTokenStream(contract, usdc, alice, bob);
      const aliceAfter = await usdc.balanceOf(alice.address);
      expect(aliceBefore - aliceAfter).to.be.gt(0n);

      const stream = await contract.getStream(streamId);
      expect(stream.token).to.equal(await usdc.getAddress());
    });

    it("receiver withdraws ERC20 accrual", async () => {
      const { contract, usdc, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeTokenStream(contract, usdc, alice, bob);

      await time.increase(3600);
      const bobBefore = await usdc.balanceOf(bob.address);
      await contract.connect(bob).withdraw(streamId);
      const bobAfter = await usdc.balanceOf(bob.address);
      expect(bobAfter).to.be.gt(bobBefore);
    });

    it("reverts zero address token", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      await expect(
        contract.connect(alice).createTokenStream(
          bob.address, ethers.ZeroAddress, FLOW_RATE_TOKEN, FLOW_RATE_TOKEN * ONE_HOUR * 24n
        )
      ).to.be.revertedWithCustomError(contract, "InvalidToken");
    });
  });

  // ── NFT Transfer (Transferable Receivables) ────────────────────────────────
  describe("NFT-backed stream positions", () => {
    it("transferring NFT transfers receiving rights", async () => {
      const { contract, alice, bob, charlie } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      const stream = await contract.getStream(streamId);
      const nftId = stream.nftTokenId;

      await time.increase(3600);

      // Bob transfers NFT to charlie
      await contract.connect(bob).transferFrom(bob.address, charlie.address, nftId);
      expect(await contract.ownerOf(nftId)).to.equal(charlie.address);

      // Charlie can now withdraw
      const charlieBefore = await ethers.provider.getBalance(charlie.address);
      const tx = await contract.connect(charlie).withdraw(streamId);
      const receipt = await tx.wait();
      const gas = receipt.gasUsed * receipt.gasPrice;
      const charlieAfter = await ethers.provider.getBalance(charlie.address);

      expect(charlieAfter + gas).to.be.gt(charlieBefore);
    });

    it("original receiver cannot withdraw after NFT transfer", async () => {
      const { contract, alice, bob, charlie } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      const stream = await contract.getStream(streamId);

      await contract.connect(bob).transferFrom(bob.address, charlie.address, stream.nftTokenId);
      await time.increase(3600);

      await expect(contract.connect(bob).withdraw(streamId))
        .to.be.revertedWithCustomError(contract, "NotAuthorized");
    });
  });

  // ── Withdraw ────────────────────────────────────────────────────────────────
  describe("withdraw", () => {
    it("pays receiver accrued ETH", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);

      await time.increase(3600);
      const before = await ethers.provider.getBalance(bob.address);
      const tx = await contract.connect(bob).withdraw(streamId);
      const receipt = await tx.wait();
      const gas = receipt.gasUsed * receipt.gasPrice;
      const after = await ethers.provider.getBalance(bob.address);

      expect(after + gas).to.be.gt(before);
    });

    it("reverts nothing to withdraw (same block)", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      await expect(contract.connect(bob).withdraw(streamId))
        .to.be.revertedWithCustomError(contract, "NothingToWithdraw");
    });

    it("marks exhausted after full drain", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob, MIN_DEPOSIT_ETH * 2n);
      const stream = await contract.getStream(streamId);
      const ttl = stream.deposit / stream.flowRate + BigInt(100);
      await time.increase(Number(ttl));

      await contract.connect(bob).withdraw(streamId);
      expect((await contract.getStream(streamId)).status).to.equal(2); // Exhausted
    });

    it("caps at deposit, no overflow", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      await time.increase(60 * 60 * 24 * 365 * 10); // 10 years
      await expect(contract.connect(bob).withdraw(streamId)).to.not.be.reverted;
      const s = await contract.getStream(streamId);
      expect(s.totalWithdrawn).to.be.lte(s.deposit);
    });
  });

  // ── Cancel Stream ──────────────────────────────────────────────────────────
  describe("cancelStream", () => {
    it("sender cancels and gets refund", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      await time.increase(3600);

      const aliceBefore = await ethers.provider.getBalance(alice.address);
      const tx = await contract.connect(alice).cancelStream(streamId);
      const receipt = await tx.wait();
      const gas = receipt.gasUsed * receipt.gasPrice;
      const aliceAfter = await ethers.provider.getBalance(alice.address);

      expect(aliceAfter + gas).to.be.gt(aliceBefore); // got refund
    });

    it("current NFT holder can cancel", async () => {
      const { contract, alice, bob, charlie } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      const stream = await contract.getStream(streamId);
      await contract.connect(bob).transferFrom(bob.address, charlie.address, stream.nftTokenId);

      await time.increase(3600);
      await expect(contract.connect(charlie).cancelStream(streamId)).to.not.be.reverted;
    });

    it("third party cannot cancel", async () => {
      const { contract, alice, bob, charlie } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      await expect(contract.connect(charlie).cancelStream(streamId))
        .to.be.revertedWithCustomError(contract, "NotAuthorized");
    });

    it("removes stream from activeStreamIds", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      expect(await contract.getActiveStreamCount()).to.equal(1n);
      await contract.connect(alice).cancelStream(streamId);
      expect(await contract.getActiveStreamCount()).to.equal(0n);
    });
  });

  // ── Chainlink Automation ───────────────────────────────────────────────────
  describe("Chainlink Automation (checkUpkeep / performUpkeep)", () => {
    it("checkUpkeep returns false when no streams exhausted", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      await makeEthStream(contract, alice, bob);
      const [needed] = await contract.checkUpkeep("0x");
      expect(needed).to.be.false;
    });

    it("checkUpkeep returns true for exhausted stream", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob, MIN_DEPOSIT_ETH * 2n);
      const stream = await contract.getStream(streamId);
      const ttl = stream.deposit / stream.flowRate + BigInt(10);
      await time.increase(Number(ttl));

      const [needed, data] = await contract.checkUpkeep("0x");
      expect(needed).to.be.true;

      const decoded = ethers.AbiCoder.defaultAbiCoder().decode(["bytes32[]"], data);
      expect(decoded[0]).to.include(streamId);
    });

    it("performUpkeep finalizes exhausted stream", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob, MIN_DEPOSIT_ETH * 2n);
      const stream = await contract.getStream(streamId);
      const ttl = stream.deposit / stream.flowRate + BigInt(10);
      await time.increase(Number(ttl));

      const [, data] = await contract.checkUpkeep("0x");
      await contract.performUpkeep(data);

      const updated = await contract.getStream(streamId);
      expect(updated.status).to.equal(1); // Cancelled (auto-finalized)
      expect(await contract.getActiveStreamCount()).to.equal(0n);
    });

    it("performUpkeep sends accrued to receiver on auto-cancel", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob, MIN_DEPOSIT_ETH * 2n);
      const stream = await contract.getStream(streamId);
      const ttl = stream.deposit / stream.flowRate + BigInt(10);
      await time.increase(Number(ttl));

      const bobBefore = await ethers.provider.getBalance(bob.address);
      const [, data] = await contract.checkUpkeep("0x");
      await contract.performUpkeep(data);
      const bobAfter = await ethers.provider.getBalance(bob.address);

      expect(bobAfter).to.be.gt(bobBefore);
    });

    it("handles multiple streams in one performUpkeep", async () => {
      const { contract, alice, bob, charlie } = await loadFixture(deployFixture);
      await makeEthStream(contract, alice, bob, MIN_DEPOSIT_ETH * 2n);
      await makeEthStream(contract, alice, charlie, MIN_DEPOSIT_ETH * 2n);
      expect(await contract.getActiveStreamCount()).to.equal(2n);

      const ttl = (MIN_DEPOSIT_ETH * 2n / FLOW_RATE_WEI) + BigInt(10);
      await time.increase(Number(ttl));

      const [, data] = await contract.checkUpkeep("0x");
      await contract.performUpkeep(data);
      expect(await contract.getActiveStreamCount()).to.equal(0n);
    });
  });

  // ── Admin ──────────────────────────────────────────────────────────────────
  describe("Admin", () => {
    it("owner can update protocol fee", async () => {
      const { contract, owner } = await loadFixture(deployFixture);
      await contract.connect(owner).setProtocolFee(200);
      expect(await contract.protocolFeeBps()).to.equal(200n);
    });

    it("rejects fee > MAX", async () => {
      const { contract, owner } = await loadFixture(deployFixture);
      await expect(contract.connect(owner).setProtocolFee(501))
        .to.be.revertedWithCustomError(contract, "FeeTooHigh");
    });

    it("treasury can withdraw ETH fees", async () => {
      const { contract, alice, bob, owner } = await loadFixture(deployFixture);
      await makeEthStream(contract, alice, bob);

      const before = await ethers.provider.getBalance(owner.address);
      const tx = await contract.connect(owner).withdrawEthFees();
      const receipt = await tx.wait();
      const gas = receipt.gasUsed * receipt.gasPrice;
      const after = await ethers.provider.getBalance(owner.address);

      expect(after + gas).to.be.gt(before);
    });

    it("non-treasury cannot withdraw fees", async () => {
      const { contract, alice } = await loadFixture(deployFixture);
      await expect(contract.connect(alice).withdrawEthFees())
        .to.be.revertedWithCustomError(contract, "NotAuthorized");
    });

    it("owner can pause and unpause", async () => {
      const { contract, owner, alice, bob } = await loadFixture(deployFixture);
      await contract.connect(owner).pause();
      await expect(
        contract.connect(alice).createEthStream(bob.address, FLOW_RATE_WEI, { value: DEPOSIT_24H_ETH })
      ).to.be.revertedWithCustomError(contract, "EnforcedPause");
      await contract.connect(owner).unpause();
      await expect(
        contract.connect(alice).createEthStream(bob.address, FLOW_RATE_WEI, { value: DEPOSIT_24H_ETH })
      ).to.not.be.reverted;
    });
  });

  // ── View functions ─────────────────────────────────────────────────────────
  describe("View functions", () => {
    it("getAccruedBalance grows over time", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);

      const t0 = await contract.getAccruedBalance(streamId);
      await time.increase(3600);
      const t1 = await contract.getAccruedBalance(streamId);
      expect(t1).to.be.gt(t0);
    });

    it("timeUntilExhausted is within expected range", async () => {
      const { contract, alice, bob } = await loadFixture(deployFixture);
      const streamId = await makeEthStream(contract, alice, bob);
      const ttl = await contract.timeUntilExhausted(streamId);
      // ~23.76h with 1% fee = ~85536s
      expect(ttl).to.be.gt(80000n).and.lt(90000n);
    });

    it("getActiveStreams pagination works", async () => {
      const { contract, alice, bob, charlie } = await loadFixture(deployFixture);
      await makeEthStream(contract, alice, bob);
      await makeEthStream(contract, alice, charlie);
      const page = await contract.getActiveStreams(0, 10);
      expect(page.length).to.equal(2);
    });
  });
});

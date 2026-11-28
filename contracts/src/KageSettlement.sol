// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Testnet prototype for Build Before Q-Day. Not audited.

import {KageTypes} from "./KageTypes.sol";
import {KageEncoding} from "./KageEncoding.sol";
import {MandateLib} from "./MandateLib.sol";
import {MerkleLib} from "./MerkleLib.sol";
import {IPqVerifier} from "./verifiers/IPqVerifier.sol";

contract KageSettlement {
    IPqVerifier public immutable verifier;
    uint64 public immutable challengeWindow;
    uint64 public immutable claimPeriod;
    uint256 public immutable minBond;

    mapping(bytes32 => KageTypes.Mandate) private _mandates;
    mapping(uint64 => KageTypes.Batch) private _batches;
    mapping(bytes32 => bool) public paidLeaf;

    address public operator;
    bytes32 public operatorKeyHash;
    uint256 public bond;

    uint64 public headBatchNo;
    bytes32 public headHeaderHash;
    uint64 public lastFinalBatchNo;

    uint256 private _locked = 1;

    modifier nonReentrant() {
        if (_locked != 1) revert KageTypes.Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(
        IPqVerifier _verifier,
        uint64 _challengeWindow,
        uint64 _claimPeriod,
        uint256 _minBond
    ) {
        verifier = _verifier;
        challengeWindow = _challengeWindow;
        claimPeriod = _claimPeriod;
        minBond = _minBond;
    }

    function registerMandate(
        KageTypes.MandateInput calldata m,
        bytes calldata userKey,
        bytes calldata agentKey,
        bytes calldata userSig
    ) external nonReentrant returns (bytes32 mandateId) {
        if (m.asset == address(0)) revert KageTypes.InvalidMandate("asset");
        uint256 rLen = m.recipients.length;
        if (rLen == 0 || rLen > 8) revert KageTypes.InvalidMandate("recipients");
        for (uint256 i = 0; i < rLen; i++) {
            address r = m.recipients[i];
            if (r == address(0)) revert KageTypes.InvalidMandate("recipients");
            for (uint256 j = i + 1; j < rLen; j++) {
                if (m.recipients[j] == r) revert KageTypes.InvalidMandate("recipients");
            }
        }
        if (m.perTxCap == 0 || m.perTxCap > m.totalCap) {
            revert KageTypes.InvalidMandate("perTxCap");
        }
        if (m.validFrom >= m.expiresAt) {
            revert KageTypes.InvalidMandate("expiresAt");
        }

        bytes32 uKeyHash = keccak256(userKey);
        bytes32 aKeyHash = keccak256(agentKey);
        mandateId = KageEncoding.mandateStructHash(
            uKeyHash,
            aKeyHash,
            m.asset,
            m.recipients,
            m.perTxCap,
            m.totalCap,
            m.validFrom,
            m.expiresAt
        );

        if (_mandates[mandateId].user != address(0)) {
            revert KageTypes.InvalidMandate("duplicate");
        }

        bytes32 d = KageEncoding.digest(block.chainid, address(this), mandateId);
        if (!verifier.verify(userKey, d, userSig)) {
            revert KageTypes.BadSignature();
        }

        KageTypes.Mandate storage stored = _mandates[mandateId];
        stored.user = msg.sender;
        stored.userKeyHash = uKeyHash;
        stored.agentKeyHash = aKeyHash;
        stored.asset = m.asset;
        stored.recipients = m.recipients;
        stored.perTxCap = m.perTxCap;
        stored.totalCap = m.totalCap;
        stored.validFrom = m.validFrom;
        stored.expiresAt = m.expiresAt;
        stored.deposited = m.totalCap;

        _safeTransferFrom(m.asset, msg.sender, address(this), m.totalCap);

        emit KageTypes.MandateRegistered(mandateId, msg.sender, m.asset, m.totalCap, m.expiresAt);
    }

    function revokeMandate(
        bytes32 id,
        uint64 revokedAt,
        bytes calldata userKey,
        bytes calldata sig
    ) external {
        KageTypes.Mandate storage m = _mandates[id];
        if (m.user == address(0)) revert KageTypes.UnknownMandate();
        if (m.revokedAt != 0) revert KageTypes.InvalidMandate("revokedAt");
        if (revokedAt == 0 || revokedAt > block.timestamp) {
            revert KageTypes.InvalidMandate("revokedAt");
        }
        if (keccak256(userKey) != m.userKeyHash) revert KageTypes.BadSignature();

        bytes32 structH = KageEncoding.revokeStructHash(id, revokedAt);
        bytes32 d = KageEncoding.digest(block.chainid, address(this), structH);
        if (!verifier.verify(userKey, d, sig)) revert KageTypes.BadSignature();

        m.revokedAt = revokedAt;
        emit KageTypes.MandateRevoked(id, revokedAt);
    }

    function bondOperator(bytes calldata operatorKey) external payable {
        if (operator != address(0) && operator != msg.sender) {
            revert KageTypes.NotOperator();
        }
        uint256 newBond = bond + msg.value;
        if (newBond < minBond) revert KageTypes.BondTooSmall();

        bytes32 keyHash = keccak256(operatorKey);
        if (operator == address(0)) {
            operator = msg.sender;
            operatorKeyHash = keyHash;
        } else if (operatorKeyHash != keyHash) {
            revert KageTypes.BadSignature();
        }
        bond = newBond;
        emit KageTypes.OperatorBonded(msg.sender, newBond);
    }

    function submitBatch(
        KageTypes.BatchHeader calldata h,
        bytes calldata operatorKey,
        bytes calldata operatorSig,
        bytes calldata ciphertext
    ) external {
        if (msg.sender != operator || bond < minBond) revert KageTypes.NotOperator();
        if (h.batchNo != headBatchNo + 1) revert KageTypes.WrongBatchNo();
        if (h.prevHeaderHash != headHeaderHash) revert KageTypes.WrongPrevHeader();
        if (h.leafCount == 0 || h.leafCount > 64) revert KageTypes.InvalidMandate("leafCount");
        if (
            h.submittedAt > block.timestamp ||
            (block.timestamp > 300 && h.submittedAt < block.timestamp - 300)
        ) {
            revert KageTypes.BadSubmittedAt();
        }
        if (keccak256(ciphertext) != h.ciphertextHash) revert KageTypes.CiphertextMismatch();
        if (keccak256(operatorKey) != operatorKeyHash) revert KageTypes.BadSignature();

        bytes32 headerH = KageEncoding.headerStructHash(h);
        bytes32 d = KageEncoding.digest(block.chainid, address(this), headerH);
        if (!verifier.verify(operatorKey, d, operatorSig)) revert KageTypes.BadSignature();

        uint64 windowEnds = uint64(block.timestamp) + challengeWindow;
        _batches[h.batchNo] = KageTypes.Batch({
            headerHash: headerH,
            actionRoot: h.actionRoot,
            ciphertextHash: h.ciphertextHash,
            leafCount: h.leafCount,
            submittedAt: h.submittedAt,
            windowEndsAt: windowEnds,
            status: KageTypes.Status.Pending
        });

        headBatchNo = h.batchNo;
        headHeaderHash = headerH;

        emit KageTypes.BatchSubmitted(
            h.batchNo,
            headerH,
            h.actionRoot,
            h.ciphertextHash,
            h.leafCount,
            windowEnds
        );
        emit KageTypes.CiphertextPosted(h.batchNo, ciphertext);
    }

    function challengeViolation(
        uint64 batchNo,
        KageTypes.ViolationCode code,
        KageTypes.LeafInput calldata leaf,
        bytes32[] calldata proof,
        KageTypes.SecondLeaf calldata second
    ) external nonReentrant {
        KageTypes.Batch storage b = _batches[batchNo];
        if (b.status != KageTypes.Status.Pending) revert KageTypes.NotPending();
        if (block.timestamp > b.windowEndsAt) revert KageTypes.WindowClosed();

        bytes32 leafH = KageEncoding.leafHash(leaf);
        if (!MerkleLib.verify(b.actionRoot, leafH, proof)) revert KageTypes.BadProof();

        KageTypes.Mandate storage m = _mandates[leaf.mandateId];
        bool registered = m.user != address(0);

        bool violated = false;
        if (!registered) {
            // Unregistered mandateId is treated as V2 (no approved recipients)
            if (code == KageTypes.ViolationCode.V2) {
                violated = true;
            }
        } else if (code == KageTypes.ViolationCode.V1) {
            violated = MandateLib.checkV1(verifier, m.agentKeyHash, block.chainid, address(this), leaf);
        } else if (code == KageTypes.ViolationCode.V2) {
            violated = MandateLib.checkV2(m.recipients, leaf.recipient);
        } else if (code == KageTypes.ViolationCode.V3) {
            violated = MandateLib.checkV3(leaf.amount, m.perTxCap);
        } else if (code == KageTypes.ViolationCode.V4) {
            violated = MandateLib.checkV4(leaf.spentAfter, m.totalCap);
        } else if (code == KageTypes.ViolationCode.V5) {
            if (second.present) {
                KageTypes.Batch storage sb = _batches[second.batchNo];
                if (sb.status != KageTypes.Status.Pending && sb.status != KageTypes.Status.Final) {
                    revert KageTypes.NotPending();
                }
                bytes32 secondH = KageEncoding.leafHash(second.leaf);
                if (!MerkleLib.verify(sb.actionRoot, secondH, second.proof)) {
                    revert KageTypes.BadProof();
                }
                violated = MandateLib.checkV5Pair(leaf, second.leaf);
            } else {
                violated = MandateLib.checkV5Single(leaf);
            }
        } else if (code == KageTypes.ViolationCode.V6) {
            violated = MandateLib.checkV6(b.submittedAt, m.validFrom, m.expiresAt, m.revokedAt);
        }

        if (!violated) revert KageTypes.ChallengeFailed();

        // Reject batchNo and every later Pending batch
        uint64 prevHead = headBatchNo;
        for (uint64 n = batchNo; n <= prevHead; n++) {
            if (_batches[n].status == KageTypes.Status.Pending) {
                _batches[n].status = KageTypes.Status.Rejected;
                emit KageTypes.BatchRejected(n, code, leafH, msg.sender);
            }
        }

        // Reset head to batchNo - 1
        uint64 newHead = batchNo - 1;
        headBatchNo = newHead;
        headHeaderHash = newHead == 0 ? bytes32(0) : _batches[newHead].headerHash;

        // Slash bond: half to challenger, half to mandate user (or challenger if unregistered)
        uint256 totalBond = bond;
        address slashedOp = operator;
        bond = 0;
        operator = address(0);
        operatorKeyHash = bytes32(0);

        uint256 toChallenger = totalBond / 2;
        uint256 toUser = totalBond - toChallenger;
        address userAddr = registered ? m.user : msg.sender;

        emit KageTypes.OperatorSlashed(slashedOp, toChallenger, toUser);

        if (toChallenger > 0) {
            _safeTransferNative(msg.sender, toChallenger);
        }
        if (toUser > 0) {
            _safeTransferNative(userAddr, toUser);
        }
    }

    function finalize(uint64 batchNo) external {
        KageTypes.Batch storage b = _batches[batchNo];
        if (b.status != KageTypes.Status.Pending) revert KageTypes.NotPending();
        if (block.timestamp <= b.windowEndsAt) revert KageTypes.WindowOpen();
        if (batchNo != lastFinalBatchNo + 1) revert KageTypes.EarlierBatchNotFinal();

        b.status = KageTypes.Status.Final;
        lastFinalBatchNo = batchNo;
        emit KageTypes.BatchFinalized(batchNo);
    }

    function withdraw(
        uint64 batchNo,
        KageTypes.LeafInput calldata leaf,
        bytes32[] calldata proof
    ) external nonReentrant {
        KageTypes.Batch storage b = _batches[batchNo];
        if (b.status != KageTypes.Status.Final) revert KageTypes.NotPending();

        bytes32 leafH = KageEncoding.leafHash(leaf);
        if (!MerkleLib.verify(b.actionRoot, leafH, proof)) revert KageTypes.BadProof();
        if (paidLeaf[leafH]) revert KageTypes.AlreadyPaid();

        KageTypes.Mandate storage m = _mandates[leaf.mandateId];
        if (m.user == address(0)) revert KageTypes.UnknownMandate();
        if (m.reclaimed) revert KageTypes.AlreadyReclaimed();

        uint64 end = m.revokedAt > m.expiresAt ? m.revokedAt : m.expiresAt;
        if (block.timestamp > uint256(end) + challengeWindow + claimPeriod) {
            revert KageTypes.TooEarly();
        }
        if (m.paid + leaf.amount > m.deposited) revert KageTypes.PoolShort();

        paidLeaf[leafH] = true;
        m.paid += leaf.amount;

        _safeTransfer(m.asset, leaf.recipient, leaf.amount);
        emit KageTypes.Withdrawn(batchNo, leafH, leaf.recipient, leaf.amount);
    }

    function reclaim(bytes32 mandateId) external nonReentrant {
        KageTypes.Mandate storage m = _mandates[mandateId];
        if (m.user == address(0)) revert KageTypes.UnknownMandate();
        if (msg.sender != m.user) revert KageTypes.BadSignature();
        if (m.reclaimed) revert KageTypes.AlreadyReclaimed();
        if (headBatchNo != lastFinalBatchNo) revert KageTypes.NotPending();

        uint64 end = m.revokedAt > m.expiresAt ? m.revokedAt : m.expiresAt;
        if (block.timestamp <= uint256(end) + challengeWindow + claimPeriod) {
            revert KageTypes.TooEarly();
        }

        m.reclaimed = true;
        uint256 remainder = m.deposited - m.paid;
        if (remainder > 0) {
            _safeTransfer(m.asset, m.user, remainder);
        }
        emit KageTypes.Reclaimed(mandateId, remainder);
    }

    // Views
    function getMandate(bytes32 mandateId) external view returns (KageTypes.Mandate memory) {
        return _mandates[mandateId];
    }

    function getRecipients(bytes32 mandateId) external view returns (address[] memory) {
        return _mandates[mandateId].recipients;
    }

    function getBatch(uint64 batchNo) external view returns (KageTypes.Batch memory) {
        return _batches[batchNo];
    }

    function isLeafPaid(bytes32 leafHash_) external view returns (bool) {
        return paidLeaf[leafHash_];
    }

    function operatorInfo() external view returns (address, bytes32, uint256) {
        return (operator, operatorKeyHash, bond);
    }

    function domainSeparatorInputs() external view returns (uint256, address) {
        return (block.chainid, address(this));
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(
            abi.encodeWithSignature("transfer(address,uint256)", to, amount)
        );
        if (!ok || (data.length > 0 && !abi.decode(data, (bool)))) {
            revert KageTypes.TransferFailed();
        }
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(
            abi.encodeWithSignature("transferFrom(address,address,uint256)", from, to, amount)
        );
        if (!ok || (data.length > 0 && !abi.decode(data, (bool)))) {
            revert KageTypes.TransferFailed();
        }
    }

    function _safeTransferNative(address to, uint256 amount) internal {
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert KageTypes.TransferFailed();
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

library KageTypes {
    enum Status {
        None,
        Pending,
        Final,
        Rejected
    }

    enum ViolationCode {
        V1,
        V2,
        V3,
        V4,
        V5,
        V6
    }

    struct MandateInput {
        address asset;
        address[] recipients;
        uint256 perTxCap;
        uint256 totalCap;
        uint64 validFrom;
        uint64 expiresAt;
    }

    struct Mandate {
        address user;
        bytes32 userKeyHash;
        bytes32 agentKeyHash;
        address asset;
        address[] recipients;
        uint256 perTxCap;
        uint256 totalCap;
        uint64 validFrom;
        uint64 expiresAt;
        uint64 revokedAt;
        uint256 deposited;
        uint256 paid;
        bool reclaimed;
    }

    struct BatchHeader {
        uint64 batchNo;
        bytes32 prevHeaderHash;
        bytes32 actionRoot;
        uint32 leafCount;
        bytes32 ciphertextHash;
        uint64 submittedAt;
    }

    struct Batch {
        bytes32 headerHash;
        bytes32 actionRoot;
        bytes32 ciphertextHash;
        uint32 leafCount;
        uint64 submittedAt;
        uint64 windowEndsAt;
        Status status;
    }

    struct LeafInput {
        bytes32 mandateId;
        uint64 seq;
        address recipient;
        uint256 amount;
        uint256 spentAfter;
        bytes32 prevLeafHash;
        bytes32 taskRef;
        bytes agentSig;
        bytes agentKey;
    }

    struct SecondLeaf {
        bool present;
        uint64 batchNo;
        LeafInput leaf;
        bytes32[] proof;
    }

    // Custom errors
    error InvalidMandate(string field);
    error BadSignature();
    error UnknownMandate();
    error NotOperator();
    error BondTooSmall();
    error WrongBatchNo();
    error WrongPrevHeader();
    error BadSubmittedAt();
    error CiphertextMismatch();
    error NotPending();
    error WindowClosed();
    error WindowOpen();
    error EarlierBatchNotFinal();
    error BadProof();
    error ChallengeFailed();
    error AlreadyPaid();
    error PoolShort();
    error TooEarly();
    error AlreadyReclaimed();
    error Reentrancy();
    error TransferFailed();

    // Events
    event MandateRegistered(
        bytes32 indexed id,
        address indexed user,
        address asset,
        uint256 totalCap,
        uint64 expiresAt
    );
    event MandateRevoked(bytes32 indexed id, uint64 revokedAt);
    event OperatorBonded(address indexed operator, uint256 bond);
    event BatchSubmitted(
        uint64 indexed batchNo,
        bytes32 headerHash,
        bytes32 actionRoot,
        bytes32 ciphertextHash,
        uint32 leafCount,
        uint64 windowEndsAt
    );
    event CiphertextPosted(uint64 indexed batchNo, bytes ciphertext);
    event BatchRejected(
        uint64 indexed batchNo,
        ViolationCode code,
        bytes32 leafHash,
        address indexed challenger
    );
    event OperatorSlashed(address indexed operator, uint256 toChallenger, uint256 toUser);
    event BatchFinalized(uint64 indexed batchNo);
    event Withdrawn(
        uint64 indexed batchNo,
        bytes32 indexed leafHash,
        address recipient,
        uint256 amount
    );
    event Reclaimed(bytes32 indexed id, uint256 amount);
}

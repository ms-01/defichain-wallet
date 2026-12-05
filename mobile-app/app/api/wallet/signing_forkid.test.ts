import BigNumber from "bignumber.js";
import { SIGHASH } from "@defichain/jellyfish-transaction";
import { MnemonicProviderData } from "@defichain/jellyfish-wallet-mnemonic";
import {
  WhaleApiClient,
  WhaleApiErrorType,
  WhaleApiException,
} from "@defichain/whale-api-client";
import { WhaleSigningInfoProvider } from "@defichain/whale-api-wallet";
import { EnvironmentNetwork } from "@waveshq/walletkit-core";
import { WalletPersistenceDataI, WalletType } from "@waveshq/walletkit-ui";
import { transferDomainSigner } from "@api/transaction/transfer_domain";
import { ConvertDirection } from "@screens/enum";
import { initJellyfishWallet } from "./index";
import { MnemonicUnprotected } from "./provider/mnemonic_unprotected";

const network = EnvironmentNetwork.LocalPlayground;

const TEST_MNEMONIC_DATA: WalletPersistenceDataI<MnemonicProviderData> = {
  version: "v1",
  type: WalletType.MNEMONIC_UNPROTECTED,
  raw: {
    words: [
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "abandon",
      "art",
    ],
    privKey:
      "235b34cd7c9f6d7e4595ffe9ae4b1cb5606df8aca2b527d20a07c8f56b2342f4",
    chainCode:
      "f40eaad21641ca7cb5ac00f9ce21cac9ba070bb673a237f7bce57acda54386a4",
  },
};

function makeSigningInfo(
  nextBlockHeight: number,
  df25Height: number,
  forkIdActive: boolean,
) {
  return {
    blocks: nextBlockHeight - 1,
    next_block_height: nextBlockHeight,
    df25_height: df25Height,
    forkid_active: forkIdActive,
    dvm_sighash: forkIdActive
      ? {
          ALL: "0x41",
          NONE: "0x42",
          SINGLE: "0x43",
          ALL_ANYONECANPAY: "0xc1",
          NONE_ANYONECANPAY: "0xc2",
          SINGLE_ANYONECANPAY: "0xc3",
          fork_id: "0x444632",
        }
      : {
          ALL: "0x01",
          NONE: "0x02",
          SINGLE: "0x03",
          ALL_ANYONECANPAY: "0x81",
          NONE_ANYONECANPAY: "0x82",
          SINGLE_ANYONECANPAY: "0x83",
          fork_id: "0x000000",
        },
  };
}

function createMockClient(scriptHex: string) {
  const client = new WhaleApiClient({
    url: "http://localhost:19553",
    network: "regtest",
    version: "v0",
  });

  const getSigningInfoMock = jest.fn();
  client.rpc.getSigningInfo = getSigningInfoMock;
  client.fee.estimate = jest.fn().mockResolvedValue(0.00005);
  client.address.listTransactionUnspent = jest.fn().mockResolvedValue([
    {
      id: "000000000000000000000000000000000000000000000000000000000000000100000000",
      hid: "000000000000000000000000000000000000000000000000000000000000000100000000",
      sort: "00000000",
      vout: {
        txid: "11".repeat(32),
        n: 0,
        value: "10.00000000",
        tokenId: 0,
        script: {
          hex: scriptHex,
        },
      },
      script: {
        type: "witness_v0_keyhash",
        hex: scriptHex,
      },
      block: {
        hash: "22".repeat(32),
        height: 100,
        time: 1700000000,
        medianTime: 1700000000,
      },
    },
  ]);

  return { client, getSigningInfoMock };
}

function getWitnessSigHashByte(sigHex: string): number {
  const buf = Buffer.from(sigHex, "hex");
  // DER signature starts with 0x30 <len> and ends with strictly 1 sighash byte
  expect(buf[0]).toBe(0x30);
  const derTotalLen = 2 + buf[1];
  expect(buf.length).toBe(derTotalLen + 1);
  return buf[buf.length - 1];
}

describe("DF25 SIGHASH_FORKID dynamic signing discovery in Light Wallet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  async function initTestAccount(scriptHexPlaceholder?: string) {
    const provider = MnemonicUnprotected.initProvider(
      TEST_MNEMONIC_DATA,
      network,
    );
    const dummyClient = new WhaleApiClient({
      url: "http://localhost:19553",
      network: "regtest",
      version: "v0",
    });
    const probeAccount = initJellyfishWallet(
      provider,
      network,
      dummyClient,
    ).get(0);
    const script = await probeAccount.getScript();
    // P2WPKH scriptPubKey hex: OP_0 (00) + PUSH20 (14) + 20-byte hash
    const pubKeyHashHex = (script.stack[1] as unknown as { hex: string }).hex;
    const scriptHex = scriptHexPlaceholder ?? `0014${pubKeyHashHex}`;

    const { client, getSigningInfoMock } = createMockClient(scriptHex);
    const wallet = initJellyfishWallet(provider, network, client);
    const account = wallet.get(0);
    return { account, client, getSigningInfoMock, script };
  }

  it("wires WhaleSigningInfoProvider into WhaleWalletAccount", async () => {
    const { account } = await initTestAccount();
    expect(account.signingInfoProvider).toBeInstanceOf(
      WhaleSigningInfoProvider,
    );
  });

  it("signs DVM UTXO transactions with SIGHASH.ALL pre-DF25 and SIGHASH.ALL_FORKID post-DF25 across the DF25Height boundary", async () => {
    const { account, getSigningInfoMock, script } = await initTestAccount();
    const df25Height = 200;

    // 1. Pre-DF25 (well below boundary)
    getSigningInfoMock.mockResolvedValueOnce(
      makeSigningInfo(150, df25Height, false),
    );
    const preTx = await account
      .withTransactionBuilder()
      .utxo.send(new BigNumber(1), script, script);
    const preSigHex = preTx.witness[0].scripts[0].hex;
    expect(getWitnessSigHashByte(preSigHex)).toBe(SIGHASH.ALL);

    // 2. Boundary block (DF25Height - 1): cache cleared to simulate progression
    account.signingInfoProvider.clearCache();
    getSigningInfoMock.mockResolvedValueOnce(
      makeSigningInfo(df25Height - 1, df25Height, false),
    );
    const boundaryPreTx = await account
      .withTransactionBuilder()
      .utxo.send(new BigNumber(1), script, script);
    expect(getWitnessSigHashByte(boundaryPreTx.witness[0].scripts[0].hex)).toBe(
      SIGHASH.ALL,
    );

    // 3. Activation block (DF25Height): near-boundary cache bypass must re-fetch immediately without manual clearCache
    getSigningInfoMock.mockResolvedValueOnce(
      makeSigningInfo(df25Height, df25Height, true),
    );
    const postTx = await account
      .withTransactionBuilder()
      .utxo.send(new BigNumber(1), script, script);
    const postSigHex = postTx.witness[0].scripts[0].hex;
    expect(getWitnessSigHashByte(postSigHex)).toBe(SIGHASH.ALL_FORKID);
    expect(postSigHex).not.toBe(preSigHex);
    expect(getSigningInfoMock).toHaveBeenCalledTimes(3);
  });

  it("signs DVM-to-EVM TransferDomain transactions dynamically across pre-DF25 and post-DF25", async () => {
    const { account, getSigningInfoMock } = await initTestAccount();
    const dvmAddress = await account.getAddress();
    const evmAddress = await account.getEvmAddress();
    const df25Height = 200;

    // Pre-DF25 TransferDomain
    getSigningInfoMock.mockResolvedValueOnce(
      makeSigningInfo(150, df25Height, false),
    );
    const preTd = await transferDomainSigner({
      account,
      sourceTokenId: "0",
      targetTokenId: "0_evm",
      amount: new BigNumber(1),
      convertDirection: ConvertDirection.dvmToEvm,
      dvmAddress,
      evmAddress,
      chainId: 1133,
      networkName: "regtest",
      nonce: 0,
    });
    expect(getWitnessSigHashByte(preTd.witness[0].scripts[0].hex)).toBe(
      SIGHASH.ALL,
    );

    // Post-DF25 TransferDomain
    account.signingInfoProvider.clearCache();
    getSigningInfoMock.mockResolvedValueOnce(
      makeSigningInfo(250, df25Height, true),
    );
    const postTd = await transferDomainSigner({
      account,
      sourceTokenId: "0",
      targetTokenId: "0_evm",
      amount: new BigNumber(1),
      convertDirection: ConvertDirection.dvmToEvm,
      dvmAddress,
      evmAddress,
      chainId: 1133,
      networkName: "regtest",
      nonce: 0,
    });
    expect(getWitnessSigHashByte(postTd.witness[0].scripts[0].hex)).toBe(
      SIGHASH.ALL_FORKID,
    );
  });

  it("falls back to legacy SIGHASH.ALL when Ocean backend returns 404 (pre-DF25 server)", async () => {
    const { account, getSigningInfoMock, script } = await initTestAccount();
    getSigningInfoMock.mockRejectedValueOnce(
      new WhaleApiException({
        code: 404,
        type: WhaleApiErrorType.NotFound,
        at: Date.now(),
        message: "Method not found",
      }),
    );

    const tx = await account
      .withTransactionBuilder()
      .utxo.send(new BigNumber(1), script, script);
    expect(getWitnessSigHashByte(tx.witness[0].scripts[0].hex)).toBe(
      SIGHASH.ALL,
    );
  });

  it("re-fetches signing info after signingInfoProvider.clearCache() (broadcast failure recovery)", async () => {
    const { account, getSigningInfoMock, script } = await initTestAccount();
    const df25Height = 500;

    // Outside boundary window: cached for TTL
    getSigningInfoMock.mockResolvedValueOnce(
      makeSigningInfo(100, df25Height, false),
    );
    await account
      .withTransactionBuilder()
      .utxo.send(new BigNumber(1), script, script);
    await account
      .withTransactionBuilder()
      .utxo.send(new BigNumber(1), script, script);
    expect(getSigningInfoMock).toHaveBeenCalledTimes(1);

    // Simulate broadcast failure triggering OceanInterface cache invalidation
    account.signingInfoProvider.clearCache();
    getSigningInfoMock.mockResolvedValueOnce(
      makeSigningInfo(600, df25Height, true),
    );
    const retriedTx = await account
      .withTransactionBuilder()
      .utxo.send(new BigNumber(1), script, script);
    expect(getSigningInfoMock).toHaveBeenCalledTimes(2);
    expect(getWitnessSigHashByte(retriedTx.witness[0].scripts[0].hex)).toBe(
      SIGHASH.ALL_FORKID,
    );
  });
});

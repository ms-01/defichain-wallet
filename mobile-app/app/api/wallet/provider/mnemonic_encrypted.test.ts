import { EncryptedProviderData } from "@defichain/jellyfish-wallet-encrypted";
import { MnemonicEncrypted } from "@api/wallet";
import { EnvironmentNetwork } from "@waveshq/walletkit-core";
import { WalletPersistenceDataI, WalletType } from "@waveshq/walletkit-ui";

jest.mock("expo-crypto", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const nodeCrypto = require("crypto");
  return {
    getRandomBytes: (byteCount: number) =>
      Uint8Array.from(nodeCrypto.randomBytes(byteCount)),
  };
});

const TEST_WORDS = [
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
];

beforeEach(() => {
  jest.clearAllMocks();
});

describe("getMnemonicHdNodeProvider for encrypted mnemonic", () => {
  it("should throw error when wallet type is not encrypted or version is not v1", () => {
    const data: WalletPersistenceDataI<EncryptedProviderData> = {
      version: "v1",
      type: WalletType.MNEMONIC_UNPROTECTED,
      raw: {
        pubKey: "",
        chainCode: "",
        encryptedPrivKey: "",
      },
    };
    const options = EnvironmentNetwork.LocalPlayground;
    const prompt = { prompt: jest.fn() };
    expect(() => {
      MnemonicEncrypted.initProvider(data, options, prompt);
    }).toThrow("Unexpected WalletPersistenceDataI");
  });

  it("should encrypt a 24-word mnemonic with a passcode and decrypt it via initProvider", async () => {
    const network = EnvironmentNetwork.LocalPlayground;
    const passcode = "000000";

    const encrypted = await MnemonicEncrypted.toData(
      TEST_WORDS,
      network,
      passcode
    );

    expect(encrypted.version).toBe("v1");
    expect(encrypted.type).toBe(WalletType.MNEMONIC_ENCRYPTED);
    expect(encrypted.raw.pubKey).toMatch(/^[0-9a-f]+$/i);
    expect(encrypted.raw.chainCode).toMatch(/^[0-9a-f]+$/i);
    expect(encrypted.raw.encryptedPrivKey.length).toBeGreaterThan(0);

    const prompt = { prompt: jest.fn().mockResolvedValue(passcode) };
    const provider = MnemonicEncrypted.initProvider(encrypted, network, prompt);
    const derived = provider.derive("0");
    const privKey = await derived.privateKey();

    expect(prompt.prompt).toHaveBeenCalledTimes(1);
    expect(privKey).toBeInstanceOf(Buffer);
    expect(privKey.length).toBe(32);
  });

  it("should resolve the npm events polyfill package with EventEmitter for Metro bundles", () => {
    const eventsPkgPath = require.resolve("events/package.json");
    // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require, import/no-dynamic-require
    const eventsPkg = require(eventsPkgPath);
    // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require, import/no-dynamic-require
    const eventsPolyfill = require(require.resolve("events/"));

    expect(eventsPkg.name).toBe("events");
    expect(typeof eventsPolyfill.EventEmitter).toBe("function");
  });
});

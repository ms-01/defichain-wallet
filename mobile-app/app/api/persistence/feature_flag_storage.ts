import AsyncStorage from "@react-native-async-storage/async-storage";
import { FeatureFlag, FeatureFlagID } from "@waveshq/walletkit-core";

const KEY = "WALLET.ENABLED_FEATURES";
const CACHED_FLAGS_KEY = "WALLET.CACHED_FEATURE_FLAGS";

async function set(features: FeatureFlagID[] = []): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(features));
}

async function get(): Promise<FeatureFlagID[]> {
  const features = (await AsyncStorage.getItem(KEY)) ?? "[]";
  return JSON.parse(features);
}

async function setCachedFlags(flags: FeatureFlag[] = []): Promise<void> {
  await AsyncStorage.setItem(CACHED_FLAGS_KEY, JSON.stringify(flags));
}

async function getCachedFlags(): Promise<FeatureFlag[]> {
  const raw = await AsyncStorage.getItem(CACHED_FLAGS_KEY);
  if (raw === null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => item !== null && typeof item === "object")
    ) {
      return parsed as FeatureFlag[];
    }
    return [];
  } catch {
    return [];
  }
}

export const FeatureFlagPersistence = {
  set,
  get,
  setCachedFlags,
  getCachedFlags,
};

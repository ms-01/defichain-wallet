import {
  getEnvironment,
  FeatureFlag,
  FeatureFlagID,
} from "@waveshq/walletkit-core";
import { useGetFeatureFlagsQuery } from "@waveshq/walletkit-ui/dist/store";
import { useNetInfo } from "@react-native-community/netinfo";
import { nativeApplicationVersion } from "expo-application";
import {
  createContext,
  ReactElement,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import * as React from "react";
import { Platform } from "react-native";
import { satisfies } from "semver";
import { FeatureFlagPersistence } from "@api";
import { useLogger } from "@shared-contexts/NativeLoggingProvider";
import { getReleaseChannel } from "@api/releaseChannel";
import {
  useNetworkContext,
  useServiceProviderContext,
} from "@waveshq/walletkit-ui";

const MAX_RETRY = 3;
const RETRY_DELAY_MS = 10000;
export interface FeatureFlagContextI {
  featureFlags: FeatureFlag[];
  enabledFeatures: FeatureFlagID[];
  updateEnabledFeatures: (features: FeatureFlagID[]) => void;
  isFeatureAvailable: (featureId: FeatureFlagID) => boolean;
  isBetaFeature: (featureId: FeatureFlagID) => boolean;
  hasBetaFeatures: boolean;
}

const FeatureFlagContext = createContext<FeatureFlagContextI>(undefined as any);

export function useFeatureFlagContext(): FeatureFlagContextI {
  return useContext(FeatureFlagContext);
}

export function FeatureFlagProvider(
  props: React.PropsWithChildren<any>,
): JSX.Element {
  const { network } = useNetworkContext();
  const { url } = useServiceProviderContext();
  const queryKey = `${network}.${url}`;
  const {
    data: remoteFeatureFlags,
    isError,
    isFetching,
    refetch,
  } = useGetFeatureFlagsQuery(queryKey);
  const logger = useLogger();
  const netInfo = useNetInfo();

  const appVersion = nativeApplicationVersion ?? "0.0.0";
  const [enabledFeatures, setEnabledFeatures] = useState<FeatureFlagID[]>([]);
  const [cachedFeatureFlags, setCachedFeatureFlags] = useState<FeatureFlag[]>(
    [],
  );
  const [retries, setRetries] = useState(0);
  const wasConnectedRef = useRef<boolean | null>(null);

  const featureFlags = remoteFeatureFlags ?? cachedFeatureFlags;

  useEffect(() => {
    setRetries(0);
  }, [queryKey]);

  useEffect(() => {
    if (remoteFeatureFlags !== undefined) {
      setRetries(0);
      setCachedFeatureFlags(remoteFeatureFlags);
      FeatureFlagPersistence.setCachedFlags(remoteFeatureFlags).catch((err) =>
        logger.error(err),
      );
    }
  }, [remoteFeatureFlags]);

  useEffect(() => {
    if (!isError || isFetching || retries >= MAX_RETRY) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setRetries((prev) => prev + 1);
      refetch();
    }, RETRY_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [isError, isFetching, retries, refetch]);

  useEffect(() => {
    const prevConnected = wasConnectedRef.current;
    if (netInfo.isConnected !== null) {
      wasConnectedRef.current = netInfo.isConnected;
    }
    if (
      prevConnected === false &&
      netInfo.isConnected === true &&
      isError &&
      !isFetching
    ) {
      setRetries(0);
      refetch();
    }
  }, [netInfo.isConnected, isError, isFetching, refetch]);

  function isBetaFeature(featureId: FeatureFlagID): boolean {
    return featureFlags.some(
      (flag: FeatureFlag) =>
        satisfies(appVersion, flag.version) &&
        flag.networks?.includes(network) &&
        flag.id === featureId &&
        flag.stage === "beta",
    );
  }

  function isFeatureAvailable(featureId: FeatureFlagID): boolean {
    return featureFlags.some((flag: FeatureFlag) => {
      if (
        flag.networks?.includes(network) &&
        flag.app?.includes("MOBILE_LW") &&
        flag.platforms?.includes(Platform.OS)
      ) {
        if (Platform.OS === "web") {
          return flag.id === featureId && checkFeatureStage(flag);
        }
        return (
          satisfies(appVersion, flag.version) &&
          flag.id === featureId &&
          checkFeatureStage(flag)
        );
      }
      return false;
    });
  }

  function checkFeatureStage(feature: FeatureFlag): boolean {
    switch (feature.stage) {
      case "alpha":
        return getEnvironment(getReleaseChannel()).debug;
      case "beta":
        return enabledFeatures.includes(feature.id);
      case "public":
        return true;
      default:
        return false;
    }
  }

  const updateEnabledFeatures = async (
    flags: FeatureFlagID[],
  ): Promise<void> => {
    setEnabledFeatures(flags);
    await FeatureFlagPersistence.set(flags);
  };

  useEffect(() => {
    let isMounted = true;
    FeatureFlagPersistence.get()
      .then((features) => {
        if (isMounted) {
          setEnabledFeatures(features);
        }
      })
      .catch((err) => logger.error(err));
    FeatureFlagPersistence.getCachedFlags()
      .then((flags) => {
        if (isMounted) {
          setCachedFeatureFlags((prev) => (prev.length > 0 ? prev : flags));
        }
      })
      .catch((err) => logger.error(err));
    return () => {
      isMounted = false;
    };
  }, []);

  const context: FeatureFlagContextI = {
    featureFlags,
    enabledFeatures,
    updateEnabledFeatures,
    isFeatureAvailable,
    isBetaFeature,
    hasBetaFeatures: featureFlags.some(
      (flag) =>
        satisfies(appVersion, flag.version) &&
        flag.networks?.includes(network) &&
        flag.platforms?.includes(Platform.OS) &&
        flag.stage === "beta",
    ),
  };

  return (
    <FeatureFlagContext.Provider value={context}>
      {props.children}
    </FeatureFlagContext.Provider>
  );
}

export function FeatureGate({
  children,
  feature,
}: {
  children: ReactElement;
  feature: FeatureFlagID;
}): JSX.Element | null {
  const { isFeatureAvailable } = useFeatureFlagContext();
  return isFeatureAvailable(feature) ? children : null;
}

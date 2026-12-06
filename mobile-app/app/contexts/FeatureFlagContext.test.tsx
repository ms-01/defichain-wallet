import React, { useEffect } from "react";
import { Text } from "react-native";
import { act, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { EnvironmentNetwork, FeatureFlag } from "@waveshq/walletkit-core";
import { FeatureFlagPersistence } from "@api/persistence/feature_flag_storage";
import {
  FeatureFlagProvider,
  useFeatureFlagContext,
} from "./FeatureFlagContext";

const mockRefetch = jest.fn();
let mockQueryState: {
  data: FeatureFlag[] | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  refetch: jest.Mock;
} = {
  data: undefined,
  isLoading: true,
  isFetching: true,
  isError: false,
  refetch: mockRefetch,
};

let mockNetInfoState: { isConnected: boolean | null } = {
  isConnected: true,
};

const mockLoggerError = jest.fn();

jest.mock("@react-native-async-storage/async-storage", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

jest.mock("@waveshq/walletkit-ui", () => ({
  useNetworkContext: () => ({
    network: "MainNet",
  }),
  useServiceProviderContext: () => ({
    url: "https://ocean.defichain.com",
    isCustomUrl: false,
  }),
}));

jest.mock("@waveshq/walletkit-ui/dist/store", () => ({
  useGetFeatureFlagsQuery: () => mockQueryState,
}));

jest.mock("@react-native-community/netinfo", () => ({
  useNetInfo: () => mockNetInfoState,
}));

jest.mock("expo-application", () => ({
  nativeApplicationVersion: "2.44.0",
}));

jest.mock("@shared-contexts/NativeLoggingProvider", () => ({
  useLogger: () => ({
    error: mockLoggerError,
  }),
}));

jest.mock("@api/releaseChannel", () => ({
  getReleaseChannel: () => "production",
}));

const SAMPLE_CACHED_FLAGS: FeatureFlag[] = [
  {
    id: "evm",
    name: "EVM",
    stage: "public",
    version: ">=2.0.0",
    description: "EVM support",
    networks: [EnvironmentNetwork.MainNet],
    platforms: ["ios", "android", "web"],
    app: ["MOBILE_LW"],
  },
];

const SAMPLE_REMOTE_FLAGS: FeatureFlag[] = [
  ...SAMPLE_CACHED_FLAGS,
  {
    id: "dfi_loan_payment",
    name: "DFI Loan Payment",
    stage: "public",
    version: ">=2.0.0",
    description: "Payback loan in DFI",
    networks: [EnvironmentNetwork.MainNet],
    platforms: ["ios", "android", "web"],
    app: ["MOBILE_LW"],
  },
];

function Consumer({ onMount }: { onMount?: () => void }): JSX.Element {
  const { featureFlags, isFeatureAvailable } = useFeatureFlagContext();

  useEffect(() => {
    onMount?.();
  }, []);

  return (
    <>
      <Text testID="flag_count">{featureFlags.length}</Text>
      <Text testID="evm_available">
        {isFeatureAvailable("evm") ? "yes" : "no"}
      </Text>
      <Text testID="loan_payment_available">
        {isFeatureAvailable("dfi_loan_payment") ? "yes" : "no"}
      </Text>
    </>
  );
}

describe("FeatureFlagProvider", () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    await AsyncStorage.clear();
    mockQueryState = {
      data: undefined,
      isLoading: true,
      isFetching: true,
      isError: false,
      refetch: mockRefetch,
    };
    mockNetInfoState = {
      isConnected: true,
    };
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it("mounts children immediately on cold start when remote query is hanging", async () => {
    const onMount = jest.fn();
    const { getByTestId } = render(
      <FeatureFlagProvider>
        <Consumer onMount={onMount} />
      </FeatureFlagProvider>,
    );

    expect(onMount).toHaveBeenCalledTimes(1);
    expect(getByTestId("flag_count").props.children).toBe(0);
    expect(getByTestId("evm_available").props.children).toBe("no");

    await act(async () => {});
  });

  it("hydrates cached flags on warm start while remote query is loading or errored without unmounting children", async () => {
    await FeatureFlagPersistence.setCachedFlags(SAMPLE_CACHED_FLAGS);
    const onMount = jest.fn();

    const { getByTestId, rerender } = render(
      <FeatureFlagProvider>
        <Consumer onMount={onMount} />
      </FeatureFlagProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("flag_count").props.children).toBe(1);
    });
    expect(getByTestId("evm_available").props.children).toBe("yes");
    expect(getByTestId("loan_payment_available").props.children).toBe("no");

    mockQueryState = {
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      refetch: mockRefetch,
    };

    rerender(
      <FeatureFlagProvider>
        <Consumer onMount={onMount} />
      </FeatureFlagProvider>,
    );

    expect(onMount).toHaveBeenCalledTimes(1);
    expect(getByTestId("flag_count").props.children).toBe(1);
    expect(getByTestId("evm_available").props.children).toBe("yes");
  });

  it("updates context reactively and persists flags when remote fetch succeeds", async () => {
    const { getByTestId, rerender } = render(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );

    expect(getByTestId("flag_count").props.children).toBe(0);

    mockQueryState = {
      data: SAMPLE_REMOTE_FLAGS,
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: mockRefetch,
    };

    rerender(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("flag_count").props.children).toBe(2);
    });
    expect(getByTestId("evm_available").props.children).toBe("yes");
    expect(getByTestId("loan_payment_available").props.children).toBe("yes");

    await waitFor(async () => {
      const persisted = await FeatureFlagPersistence.getCachedFlags();
      expect(persisted).toEqual(SAMPLE_REMOTE_FLAGS);
    });
  });

  it("schedules bounded background retries on error without unmounting children and cleans up timers on unmount", async () => {
    const onMount = jest.fn();
    mockQueryState = {
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      refetch: mockRefetch,
    };

    const { unmount } = render(
      <FeatureFlagProvider>
        <Consumer onMount={onMount} />
      </FeatureFlagProvider>,
    );

    await act(async () => {});
    expect(onMount).toHaveBeenCalledTimes(1);
    expect(mockRefetch).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(2);

    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(3);

    // Must not schedule additional retries past MAX_RETRY while staying online
    act(() => {
      jest.advanceTimersByTime(30000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(3);
    expect(onMount).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("clears pending retry timer on unmount", async () => {
    mockQueryState = {
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      refetch: mockRefetch,
    };

    const { unmount } = render(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );

    await act(async () => {});
    unmount();

    act(() => {
      jest.advanceTimersByTime(15000);
    });
    expect(mockRefetch).not.toHaveBeenCalled();
  });

  it("recovers on offline-to-online transition after retries are exhausted and does not loop while staying online", async () => {
    mockNetInfoState = { isConnected: false };
    mockQueryState = {
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      refetch: mockRefetch,
    };

    const { getByTestId, rerender } = render(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );

    await act(async () => {});

    // Exhaust MAX_RETRY while offline
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(3);

    // Connectivity returns (false -> true): triggers recovery refetch and resets retry counter
    mockNetInfoState = { isConnected: true };
    rerender(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );
    expect(mockRefetch).toHaveBeenCalledTimes(4);

    // Re-rendering while staying online (isConnected stays true) must not trigger extra immediate refetches
    rerender(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );
    expect(mockRefetch).toHaveBeenCalledTimes(4);

    // Simulate recovery succeeding
    mockQueryState = {
      data: SAMPLE_REMOTE_FLAGS,
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: mockRefetch,
    };
    rerender(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );

    await waitFor(() => {
      expect(getByTestId("flag_count").props.children).toBe(2);
    });
  });

  it("does not trigger extra refetch after MAX_RETRY is exhausted while isConnected remains true", async () => {
    mockNetInfoState = { isConnected: true };
    mockQueryState = {
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      refetch: mockRefetch,
    };

    const { rerender } = render(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );

    await act(async () => {});

    // Exhaust MAX_RETRY while online
    for (let i = 0; i < 3; i += 1) {
      act(() => {
        jest.advanceTimersByTime(10000);
      });
    }
    expect(mockRefetch).toHaveBeenCalledTimes(3);

    // Simulate isFetching toggling true -> false after final failed attempt while isConnected stays true
    mockQueryState = {
      ...mockQueryState,
      isFetching: true,
    };
    rerender(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );
    mockQueryState = {
      ...mockQueryState,
      isFetching: false,
    };
    rerender(
      <FeatureFlagProvider>
        <Consumer />
      </FeatureFlagProvider>,
    );

    act(() => {
      jest.advanceTimersByTime(30000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(3);
  });
});

describe("FeatureFlagPersistence.getCachedFlags", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("returns empty array when storage is empty", async () => {
    expect(await FeatureFlagPersistence.getCachedFlags()).toEqual([]);
  });

  it("returns empty array on malformed JSON", async () => {
    await AsyncStorage.setItem("WALLET.CACHED_FEATURE_FLAGS", "{invalid-json");
    expect(await FeatureFlagPersistence.getCachedFlags()).toEqual([]);
  });

  it("returns empty array when stored JSON is not an array of objects", async () => {
    await AsyncStorage.setItem(
      "WALLET.CACHED_FEATURE_FLAGS",
      JSON.stringify({ id: "evm" }),
    );
    expect(await FeatureFlagPersistence.getCachedFlags()).toEqual([]);

    await AsyncStorage.setItem(
      "WALLET.CACHED_FEATURE_FLAGS",
      JSON.stringify([null, 123, "evm"]),
    );
    expect(await FeatureFlagPersistence.getCachedFlags()).toEqual([]);
  });

  it("persists and reads back valid feature flags", async () => {
    await FeatureFlagPersistence.setCachedFlags(SAMPLE_REMOTE_FLAGS);
    expect(await FeatureFlagPersistence.getCachedFlags()).toEqual(
      SAMPLE_REMOTE_FLAGS,
    );
  });
});

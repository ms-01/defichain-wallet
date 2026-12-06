import React from "react";
import { Text } from "react-native";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { act, render } from "@testing-library/react-native";
import { WhaleClientTimeoutException } from "@defichain/whale-api-client";
import { EnvironmentNetwork } from "@waveshq/walletkit-core";
import { block } from "@waveshq/walletkit-ui/dist/store/block";
import { STATS_TIMEOUT_MS, StatsProvider } from "./StatsProvider";

const mockStatsGet = jest.fn();
const mockNewWhaleAPIClient = jest.fn();
const mockNewOceanOptions = jest.fn();
const mockLoggerError = jest.fn();

let mockNetwork = EnvironmentNetwork.MainNet;
let mockService: { url: string; isCustomUrl?: boolean } | undefined = {
  url: "https://ocean.defichain.com",
  isCustomUrl: false,
};

jest.mock("@waveshq/walletkit-core", () => {
  const actual = jest.requireActual("@waveshq/walletkit-core");
  return {
    ...actual,
    newOceanOptions: (...args: any[]) => mockNewOceanOptions(...args),
    newWhaleAPIClient: (...args: any[]) => mockNewWhaleAPIClient(...args),
  };
});

jest.mock("@waveshq/walletkit-ui", () => ({
  useNetworkContext: () => ({
    network: mockNetwork,
  }),
  useServiceProviderContext: () => mockService,
}));

jest.mock("@shared-contexts/NativeLoggingProvider", () => ({
  useLogger: () => ({
    error: mockLoggerError,
  }),
}));

function createTestStore() {
  return configureStore({
    reducer: {
      block: block.reducer,
    },
  });
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("StatsProvider", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockNetwork = EnvironmentNetwork.MainNet;
    mockService = {
      url: "https://ocean.defichain.com",
      isCustomUrl: false,
    };
    mockNewOceanOptions.mockImplementation(
      (network: EnvironmentNetwork, url?: string) => ({
        url: url ?? "https://ocean.defichain.com",
        network: network.toLowerCase(),
        version: "v0",
      }),
    );
    mockNewWhaleAPIClient.mockImplementation(() => ({
      stats: {
        get: mockStatsGet,
      },
    }));
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it("constructs a dedicated WhaleApiClient with STATS_TIMEOUT_MS and respects custom service.url", () => {
    mockService = {
      url: "https://custom-ocean.example.com",
      isCustomUrl: true,
    };
    mockStatsGet.mockResolvedValue({
      count: { blocks: 100, masternodes: 10 },
      tvl: { dex: 5000 },
    });

    const store = createTestStore();
    render(
      <Provider store={store}>
        <StatsProvider>
          <Text>child</Text>
        </StatsProvider>
      </Provider>,
    );

    expect(STATS_TIMEOUT_MS).toBe(10000);
    expect(mockNewOceanOptions).toHaveBeenCalledWith(
      EnvironmentNetwork.MainNet,
      "https://custom-ocean.example.com",
    );
    expect(mockNewWhaleAPIClient).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://custom-ocean.example.com",
        timeout: STATS_TIMEOUT_MS,
      }),
    );
  });

  it("handles undefined ServiceProvider context safely", () => {
    mockService = undefined;
    mockStatsGet.mockResolvedValue({
      count: { blocks: 1, masternodes: 1 },
      tvl: { dex: 0 },
    });

    const store = createTestStore();
    render(
      <Provider store={store}>
        <StatsProvider>
          <Text>child</Text>
        </StatsProvider>
      </Provider>,
    );

    expect(mockNewOceanOptions).toHaveBeenCalledWith(
      EnvironmentNetwork.MainNet,
      undefined,
    );
    expect(mockNewWhaleAPIClient).toHaveBeenCalledWith(
      expect.objectContaining({
        timeout: STATS_TIMEOUT_MS,
      }),
    );
  });

  it("marks block disconnected on WhaleClientTimeoutException and recovers on subsequent successful poll", async () => {
    const timeoutErr = new WhaleClientTimeoutException(STATS_TIMEOUT_MS);
    mockStatsGet.mockRejectedValueOnce(timeoutErr).mockResolvedValueOnce({
      count: { blocks: 4200000, masternodes: 5000 },
      tvl: { dex: 123456 },
    });

    const store = createTestStore();
    render(
      <Provider store={store}>
        <StatsProvider>
          <Text>child</Text>
        </StatsProvider>
      </Provider>,
    );

    // Initial poll fires after 1000ms and rejects with timeout
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    await flushMicrotasks();

    expect(mockStatsGet).toHaveBeenCalledTimes(1);
    expect(store.getState().block.connected).toBe(false);
    expect(store.getState().block.count).toBe(0);
    expect(store.getState().block.lastSync).toBeDefined();
    expect(mockLoggerError).toHaveBeenCalledWith(timeoutErr);

    // Next polling tick (30s on MainNet) succeeds and flips connected back to true
    act(() => {
      jest.advanceTimersByTime(30000);
    });
    await flushMicrotasks();

    expect(mockStatsGet).toHaveBeenCalledTimes(2);
    expect(store.getState().block.connected).toBe(true);
    expect(store.getState().block.count).toBe(4200000);
    expect(store.getState().block.masternodeCount).toBe(5000);
    expect(store.getState().block.tvl).toBe(123456);
    expect(store.getState().block.lastSuccessfulSync).toBeDefined();
  });

  it("prevents overlapping stats.get() calls while a request is in flight and resumes after settlement", async () => {
    mockNetwork = EnvironmentNetwork.LocalPlayground; // 3000ms polling interval

    let rejectFirst!: (err: Error) => void;
    mockStatsGet
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValueOnce({
        count: { blocks: 42, masternodes: 5 },
        tvl: { dex: 99 },
      });

    const store = createTestStore();
    render(
      <Provider store={store}>
        <StatsProvider>
          <Text>child</Text>
        </StatsProvider>
      </Provider>,
    );

    // Initial poll at 1000ms
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockStatsGet).toHaveBeenCalledTimes(1);

    // Multiple 3s ticks while first request is still pending must not overlap
    act(() => {
      jest.advanceTimersByTime(9000);
    });
    expect(mockStatsGet).toHaveBeenCalledTimes(1);

    // Settle first request with timeout error -> inFlight resets in finally
    rejectFirst(new WhaleClientTimeoutException(STATS_TIMEOUT_MS));
    await flushMicrotasks();
    expect(store.getState().block.connected).toBe(false);

    // Next 3s tick fires cleanly and recovers
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    await flushMicrotasks();

    expect(mockStatsGet).toHaveBeenCalledTimes(2);
    expect(store.getState().block.connected).toBe(true);
    expect(store.getState().block.count).toBe(42);
  });

  it("cancels stale dispatches when unmounted while a stats request is pending", async () => {
    let resolvePending!: (val: any) => void;
    mockStatsGet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        }),
    );

    const store = createTestStore();
    const { unmount } = render(
      <Provider store={store}>
        <StatsProvider>
          <Text>child</Text>
        </StatsProvider>
      </Provider>,
    );

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockStatsGet).toHaveBeenCalledTimes(1);

    unmount();
    expect(store.getState().block.isPolling).toBe(false);

    // Resolve after unmount: must not update block count or connected state
    resolvePending({
      count: { blocks: 999, masternodes: 99 },
      tvl: { dex: 1234 },
    });
    await flushMicrotasks();

    expect(store.getState().block.count).toBeUndefined();
    expect(store.getState().block.connected).toBe(false);
  });
});

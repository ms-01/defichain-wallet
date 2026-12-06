import { configureStore } from "@reduxjs/toolkit";
import {
  announcementWebsiteSlice,
  FEATURE_FLAGS_TIMEOUT_MS,
  statusWebsiteSlice,
  WEBSITE_API_TIMEOUT_MS,
} from "./website";

function createTestStore() {
  return configureStore({
    reducer: {
      [announcementWebsiteSlice.reducerPath]: announcementWebsiteSlice.reducer,
      [statusWebsiteSlice.reducerPath]: statusWebsiteSlice.reducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false })
        .concat(announcementWebsiteSlice.middleware)
        .concat(statusWebsiteSlice.middleware),
  });
}

function createAbortableHangingFetch(): {
  mockFetch: jest.Mock;
  signals: AbortSignal[];
} {
  const signals: AbortSignal[] = [];
  const mockFetch = jest.fn(
    (input: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        const signal =
          init?.signal ??
          (typeof input === "object" && input !== null && "signal" in input
            ? (input as Request).signal
            : undefined);

        if (signal !== undefined) {
          signals.push(signal);
          const onAbort = (): void => {
            const abortError = new Error("The operation was aborted.");
            abortError.name = "AbortError";
            reject(abortError);
          };
          if (signal.aborted) {
            onAbort();
          } else {
            signal.addEventListener("abort", onAbort, { once: true });
          }
        }
      }),
  );

  return { mockFetch, signals };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("website RTK Query slices timeout configuration", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    global.fetch = originalFetch;
  });

  it("exports expected timeout constants", () => {
    expect(FEATURE_FLAGS_TIMEOUT_MS).toBe(5000);
    expect(WEBSITE_API_TIMEOUT_MS).toBe(10000);
  });

  it("aborts hanging getFeatureFlags request after FEATURE_FLAGS_TIMEOUT_MS with TIMEOUT_ERROR", async () => {
    const { mockFetch, signals } = createAbortableHangingFetch();
    global.fetch = mockFetch as unknown as typeof fetch;

    const store = createTestStore();
    const request = store.dispatch(
      announcementWebsiteSlice.endpoints.getFeatureFlags.initiate(
        "MainNet.default",
      ),
    );
    await flushMicrotasks();

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    // Just before timeout: still pending, not aborted
    jest.advanceTimersByTime(FEATURE_FLAGS_TIMEOUT_MS - 1);
    expect(signals[0].aborted).toBe(false);

    // At timeout: aborted and resolves with error state
    jest.advanceTimersByTime(1);
    expect(signals[0].aborted).toBe(true);

    const result = await request;
    expect(result.isError).toBe(true);
    expect(result.error).toMatchObject({ name: "AbortError" });
  });

  it("aborts hanging statusWebsiteSlice request after WEBSITE_API_TIMEOUT_MS", async () => {
    const { mockFetch, signals } = createAbortableHangingFetch();
    global.fetch = mockFetch as unknown as typeof fetch;

    const store = createTestStore();
    const request = store.dispatch(
      statusWebsiteSlice.endpoints.getOceanStatus.initiate({}),
    );
    await flushMicrotasks();

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    // Still pending after 5s (feature-flag timeout does not apply to status slice)
    jest.advanceTimersByTime(FEATURE_FLAGS_TIMEOUT_MS);
    expect(signals[0].aborted).toBe(false);

    // Just before 10s: still pending
    jest.advanceTimersByTime(
      WEBSITE_API_TIMEOUT_MS - FEATURE_FLAGS_TIMEOUT_MS - 1,
    );
    expect(signals[0].aborted).toBe(false);

    // At 10s: aborted and resolves with error state
    jest.advanceTimersByTime(1);
    expect(signals[0].aborted).toBe(true);

    const result = await request;
    expect(result.isError).toBe(true);
    expect(result.error).toMatchObject({ name: "AbortError" });
  });

  it("resolves getFeatureFlags cleanly when fetch responds before timeout", async () => {
    const flags = [{ id: "evm", name: "EVM", stage: "public" }];
    const mockFetch = jest.fn().mockResolvedValue(
      new Response(JSON.stringify(flags), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    global.fetch = mockFetch as unknown as typeof fetch;

    const store = createTestStore();
    const result = await store.dispatch(
      announcementWebsiteSlice.endpoints.getFeatureFlags.initiate(
        "MainNet.default",
      ),
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(result.isSuccess).toBe(true);
    expect(result.data).toEqual(flags);
  });
});

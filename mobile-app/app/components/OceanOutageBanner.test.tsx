import React from "react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { fireEvent, render } from "@testing-library/react-native";
import { block } from "@waveshq/walletkit-ui/dist/store/block";
import { OceanOutageBanner } from "./OceanOutageBanner";

const mockNavigate = jest.fn();
const mockRetry = jest.fn();
let mockIsRetrying = false;
let mockNetInfo: { type: string; isConnected: boolean | null } = {
  type: "wifi",
  isConnected: true,
};

jest.mock("@react-native-community/netinfo", () => ({
  useNetInfo: () => mockNetInfo,
}));

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 10, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@waveshq/walletkit-ui", () => ({
  useThemeContext: () => ({
    isLight: true,
  }),
}));

jest.mock("@shared-contexts/StatsProvider", () => ({
  useStatsContext: () => ({
    retry: mockRetry,
    isRetrying: mockIsRetrying,
  }),
}));

function createTestStore(preloadedBlock?: {
  connected?: boolean;
  lastSync?: string;
}) {
  return configureStore({
    reducer: {
      block: block.reducer,
    },
    preloadedState: {
      block: {
        count: 0,
        masternodeCount: 0,
        connected: preloadedBlock?.connected ?? false,
        isPolling: false,
        lastSync: preloadedBlock?.lastSync,
        lastSuccessfulSync: undefined,
        tvl: 0,
      },
    },
  });
}

describe("OceanOutageBanner", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsRetrying = false;
    mockNetInfo = { type: "wifi", isConnected: true };
  });

  it("renders nothing on cold start before the first stats sync completes", () => {
    const store = createTestStore({ connected: false, lastSync: undefined });
    const { queryByTestId } = render(
      <Provider store={store}>
        <OceanOutageBanner />
      </Provider>,
    );

    expect(queryByTestId("ocean_outage_banner")).toBeNull();
  });

  it("renders nothing when Ocean API is connected", () => {
    const store = createTestStore({
      connected: true,
      lastSync: "2026-12-06T12:00:00Z",
    });
    const { queryByTestId } = render(
      <Provider store={store}>
        <OceanOutageBanner />
      </Provider>,
    );

    expect(queryByTestId("ocean_outage_banner")).toBeNull();
  });

  it("renders nothing when the device itself is offline", () => {
    mockNetInfo = { type: "none", isConnected: false };
    const store = createTestStore({
      connected: false,
      lastSync: "2026-12-06T12:00:00Z",
    });
    const { queryByTestId } = render(
      <Provider store={store}>
        <OceanOutageBanner />
      </Provider>,
    );

    expect(queryByTestId("ocean_outage_banner")).toBeNull();
  });

  it("renders the outage banner with Retry and Switch Provider actions when device is online but Ocean is unreachable", () => {
    const store = createTestStore({
      connected: false,
      lastSync: "2026-12-06T12:00:00Z",
    });
    const { getByTestId, queryByTestId } = render(
      <Provider store={store}>
        <OceanOutageBanner />
      </Provider>,
    );

    expect(getByTestId("ocean_outage_banner")).toBeTruthy();
    expect(getByTestId("ocean_outage_banner_message")).toBeTruthy();
    expect(getByTestId("ocean_outage_retry_button")).toBeTruthy();
    expect(getByTestId("ocean_outage_switch_provider_button")).toBeTruthy();
    expect(queryByTestId("ocean_outage_retrying_indicator")).toBeNull();
  });

  it("triggers immediate retry when Retry button is pressed", () => {
    const store = createTestStore({
      connected: false,
      lastSync: "2026-12-06T12:00:00Z",
    });
    const { getByTestId } = render(
      <Provider store={store}>
        <OceanOutageBanner />
      </Provider>,
    );

    fireEvent.press(getByTestId("ocean_outage_retry_button"));
    expect(mockRetry).toHaveBeenCalledTimes(1);
  });

  it("shows reconnecting indicator and disables Retry button while retrying", () => {
    mockIsRetrying = true;
    const store = createTestStore({
      connected: false,
      lastSync: "2026-12-06T12:00:00Z",
    });
    const { getByTestId, getByText } = render(
      <Provider store={store}>
        <OceanOutageBanner />
      </Provider>,
    );

    expect(getByTestId("ocean_outage_retrying_indicator")).toBeTruthy();
    expect(getByText("Reconnecting...")).toBeTruthy();

    fireEvent.press(getByTestId("ocean_outage_retry_button"));
    expect(mockRetry).not.toHaveBeenCalled();
  });

  it("navigates directly to ServiceProviderScreen when Switch Provider is pressed", () => {
    const store = createTestStore({
      connected: false,
      lastSync: "2026-12-06T12:00:00Z",
    });
    const { getByTestId } = render(
      <Provider store={store}>
        <OceanOutageBanner />
      </Provider>,
    );

    fireEvent.press(getByTestId("ocean_outage_switch_provider_button"));
    expect(mockNavigate).toHaveBeenCalledWith("App", {
      screen: "Portfolio",
      params: {
        screen: "Settings",
        params: {
          screen: "ServiceProviderScreen",
          params: {},
        },
      },
    });
  });
});

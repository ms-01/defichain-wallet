import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  PropsWithChildren,
} from "react";
import {
  isPlayground,
  newOceanOptions,
  newWhaleAPIClient,
} from "@waveshq/walletkit-core";
import { block } from "@waveshq/walletkit-ui/dist/store/block";
import {
  useNetworkContext,
  useServiceProviderContext,
} from "@waveshq/walletkit-ui";
import { useLogger } from "@shared-contexts/NativeLoggingProvider";
import { useAppDispatch } from "@hooks/useAppDispatch";

export const STATS_TIMEOUT_MS = 10000;

export interface StatsContextI {
  retry: () => void;
  isRetrying: boolean;
}

const StatsContext = createContext<StatsContextI>({
  retry: () => {},
  isRetrying: false,
});

export function useStatsContext(): StatsContextI {
  return useContext(StatsContext);
}

export function StatsProvider(
  props: PropsWithChildren<any>,
): JSX.Element | null {
  const { network } = useNetworkContext();
  // Do not destructure, some trees/tests are not wrapped with ServiceProvider
  const service = useServiceProviderContext();
  const logger = useLogger();
  const api = useMemo(
    () =>
      newWhaleAPIClient({
        ...newOceanOptions(network, service?.url),
        timeout: STATS_TIMEOUT_MS,
      }),
    [network, service?.url],
  );
  const interval: number = isPlayground(network) ? 3000 : 30000;

  const dispatch = useAppDispatch();
  const [isRetrying, setIsRetrying] = useState<boolean>(false);
  const inFlightRef = useRef<boolean>(false);
  const generationRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const loggerRef = useRef(logger);
  loggerRef.current = logger;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(
    (isManualRetry: boolean = false): void => {
      if (inFlightRef.current) {
        return;
      }
      const generation = generationRef.current;
      inFlightRef.current = true;
      if (isManualRetry && isMountedRef.current) {
        setIsRetrying(true);
      }
      dispatch(block.actions.setPolling(true));
      // if blockchain is connected successfully, update both lastSync & lastSuccessfulSync to current date
      api.stats
        .get()
        .then(({ count, tvl }) => {
          if (generationRef.current !== generation) {
            return;
          }
          dispatch(
            block.actions.updateBlockDetails({
              count: count.blocks,
              masternodeCount: count.masternodes,
              lastSync: new Date().toString(),
              lastSuccessfulSync: new Date().toString(),
              tvl: tvl?.dex ?? 0,
            }),
          );
          dispatch(block.actions.setConnected(true));
        })
        .catch((err) => {
          if (generationRef.current !== generation) {
            return;
          }
          // if blockchain is not connected successfully, only update value of lastSync to current date
          dispatch(
            block.actions.updateBlockDetails({
              count: 0,
              masternodeCount: 0,
              lastSync: new Date().toString(),
            }),
          );
          dispatch(block.actions.setConnected(false));
          loggerRef.current.error(err);
        })
        .finally(() => {
          if (generationRef.current === generation) {
            inFlightRef.current = false;
            if (isManualRetry && isMountedRef.current) {
              setIsRetrying(false);
            }
          }
        });
    },
    [api, dispatch],
  );

  const retry = useCallback((): void => {
    refresh(true);
  }, [refresh]);

  useEffect(() => {
    // TODO: https://reactnative.dev/docs/appstate refactor to support app app refreshing
    //  isPolling is a good indicator of background polling
    //  we can use AppState to suspend and activate polling based on user activity
    let intervalID: NodeJS.Timeout;
    const timeoutID: NodeJS.Timeout = setTimeout(() => {
      refresh();
      intervalID = setInterval(() => {
        refresh();
      }, interval);
    }, 1000);

    return () => {
      generationRef.current += 1;
      inFlightRef.current = false;
      if (isMountedRef.current) {
        setIsRetrying(false);
      }
      dispatch(block.actions.setPolling(false));
      if (intervalID !== undefined) {
        clearInterval(intervalID);
      }
      clearTimeout(timeoutID);
    };
  }, [api, interval, network, dispatch, refresh]);

  const contextValue = useMemo<StatsContextI>(
    () => ({
      retry,
      isRetrying,
    }),
    [retry, isRetrying],
  );

  return (
    <StatsContext.Provider value={contextValue}>
      {props.children}
    </StatsContext.Provider>
  );
}

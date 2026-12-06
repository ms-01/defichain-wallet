import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import {
  AnnouncementData,
  DeFiChainStatus,
  FeatureFlag,
  PoolpairWithStabInfo,
} from "@waveshq/walletkit-core";

export const FEATURE_FLAGS_TIMEOUT_MS = 5000;
export const WEBSITE_API_TIMEOUT_MS = 10000;

export const statusWebsiteSlice = createApi({
  reducerPath: "websiteStatus",
  baseQuery: fetchBaseQuery({
    baseUrl: "https://api.status.jellyfishsdk.com",
    timeout: WEBSITE_API_TIMEOUT_MS,
  }),
  endpoints: (builder) => ({
    getBlockchainStatus: builder.query<DeFiChainStatus, any>({
      query: () => ({
        url: "/blockchain",
        method: "GET",
      }),
    }),
    // Ocean API
    getOceanStatus: builder.query<DeFiChainStatus, any>({
      query: () => ({
        url: "/overall",
        method: "GET",
      }),
    }),
  }),
});

export const announcementWebsiteSlice = createApi({
  reducerPath: "website",
  baseQuery: fetchBaseQuery({
    baseUrl: "https://wallet.defichain.com/api/v0",
    timeout: WEBSITE_API_TIMEOUT_MS,
  }),
  endpoints: (builder) => ({
    getAnnouncements: builder.query<AnnouncementData[], any>({
      query: () => ({
        url: "/announcements",
        method: "GET",
        headers: {
          "Access-Control-Allow-Origin": "*",
          mode: "no-cors",
        },
      }),
    }),
    getFeatureFlags: builder.query<FeatureFlag[], any>({
      query: () => ({
        url: "/settings/flags",
        method: "GET",
        timeout: FEATURE_FLAGS_TIMEOUT_MS,
        headers: {
          "Access-Control-Allow-Origin": "*",
          mode: "no-cors",
        },
      }),
    }),
    getPairsWithStabilizationFee: builder.query<PoolpairWithStabInfo[], any>({
      query: (reqParams) => ({
        url: "/wallet/pairs-with-stab-info",
        params: reqParams,
        method: "GET",
        headers: {
          "Access-Control-Allow-Origin": "*",
          mode: "no-cors",
        },
      }),
    }),
  }),
});

export const { useGetBlockchainStatusQuery, useGetOceanStatusQuery } =
  statusWebsiteSlice;

export const {
  useGetAnnouncementsQuery,
  useGetFeatureFlagsQuery,
  usePrefetch,
  useGetPairsWithStabilizationFeeQuery,
} = announcementWebsiteSlice;

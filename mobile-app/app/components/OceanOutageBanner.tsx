import { ActivityIndicator, TouchableOpacity, View } from "react-native";
import { useNetInfo } from "@react-native-community/netinfo";
import { NavigationProp, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSelector } from "react-redux";
import { RootState } from "@store";
import { useStatsContext } from "@shared-contexts/StatsProvider";
import { ThemedIcon, ThemedTextV2, ThemedViewV2 } from "@components/themed";
import { getColor, tailwind } from "@tailwind";
import { translate } from "@translations";

export function OceanOutageBanner(): JSX.Element | null {
  const netInfo = useNetInfo();
  const { connected, lastSync } = useSelector(
    (state: RootState) => state.block,
  );
  const { retry, isRetrying } = useStatsContext();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavigationProp<Record<string, object>>>();

  if (netInfo.isConnected === false || lastSync === undefined || connected) {
    return null;
  }

  const onSwitchProvider = (): void => {
    navigation.navigate("App", {
      screen: "Portfolio",
      params: {
        screen: translate("PortfolioNavigator", "Settings"),
        params: {
          screen: "ServiceProviderScreen",
          params: {},
        },
      },
    });
  };

  return (
    <ThemedViewV2
      testID="ocean_outage_banner"
      light={tailwind("bg-mono-light-v2-00")}
      dark={tailwind("bg-mono-dark-v2-00")}
      style={[
        tailwind("px-4 pb-3 border-b-0.5 border-orange-v2"),
        { paddingTop: insets.top + 8 },
      ]}
    >
      <View style={tailwind("flex-row items-start")}>
        <ThemedIcon
          iconType="MaterialIcons"
          name="warning"
          size={18}
          light={tailwind("text-orange-v2")}
          dark={tailwind("text-orange-v2")}
          style={tailwind("mr-2 mt-0.5")}
        />
        <ThemedTextV2
          testID="ocean_outage_banner_message"
          light={tailwind("text-orange-v2")}
          dark={tailwind("text-orange-v2")}
          style={tailwind("text-xs font-normal-v2 flex-1")}
        >
          {translate(
            "components/OceanOutageBanner",
            "Unable to reach the Ocean API. Balances and data may be outdated.",
          )}
        </ThemedTextV2>
      </View>

      <View style={tailwind("flex-row items-center mt-2")}>
        <TouchableOpacity
          testID="ocean_outage_retry_button"
          accessibilityRole="button"
          disabled={isRetrying}
          onPress={retry}
          style={tailwind(
            "flex-row items-center px-3 py-1.5 rounded-full border-0.5 border-orange-v2 mr-2",
            { "opacity-60": isRetrying },
          )}
        >
          {isRetrying && (
            <ActivityIndicator
              testID="ocean_outage_retrying_indicator"
              size="small"
              color={getColor("orange-v2")}
              style={tailwind("mr-1.5")}
            />
          )}
          <ThemedTextV2
            light={tailwind("text-orange-v2")}
            dark={tailwind("text-orange-v2")}
            style={tailwind("text-xs font-semibold-v2")}
          >
            {isRetrying
              ? translate("components/OceanOutageBanner", "Reconnecting...")
              : translate("components/OceanOutageBanner", "Retry")}
          </ThemedTextV2>
        </TouchableOpacity>

        <TouchableOpacity
          testID="ocean_outage_switch_provider_button"
          accessibilityRole="button"
          onPress={onSwitchProvider}
          style={tailwind(
            "flex-row items-center px-3 py-1.5 rounded-full border-0.5 border-orange-v2",
          )}
        >
          <ThemedTextV2
            light={tailwind("text-orange-v2")}
            dark={tailwind("text-orange-v2")}
            style={tailwind("text-xs font-semibold-v2")}
          >
            {translate("components/OceanOutageBanner", "Switch Provider")}
          </ThemedTextV2>
        </TouchableOpacity>
      </View>
    </ThemedViewV2>
  );
}

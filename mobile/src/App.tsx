import React, { useEffect } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Activity, MessageSquare, PackageCheck, Store } from "lucide-react-native";

import { I18nProvider, useI18n } from "@/i18n/I18nContext";
import { InboxScreen } from "@/screens/InboxScreen";
import { LockScreen } from "@/screens/LockScreen";
import { OpsStoreScreen } from "@/screens/OpsStoreScreen";
import { OrdersScreen } from "@/screens/OrdersScreen";
import { PulseHomeScreen } from "@/screens/PulseHomeScreen";
import { WelcomePairScreen } from "@/screens/WelcomePairScreen";
import { AppStoreProvider, useAppStore } from "@/state/AppStoreContext";
import { ThemeProvider, useTheme } from "@/theme/ThemeContext";

const Tab = createBottomTabNavigator();

function MainTabs() {
  const { palette } = useTheme();
  const { t } = useI18n();
  const { pulse, conversations, toast, clearToast } = useAppStore();

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(clearToast, 2600);
    return () => clearTimeout(timer);
  }, [clearToast, toast]);

  const unreadInbox = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <NavigationContainer>
        <Tab.Navigator
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: palette.primary,
            tabBarInactiveTintColor: palette.textSubtle,
            tabBarStyle: {
              backgroundColor: palette.tabBar,
              borderTopColor: palette.tabBarBorder,
              height: 64,
              paddingBottom: 8,
              paddingTop: 6,
            },
            tabBarLabelStyle: {
              fontSize: 11.5,
              fontWeight: "700",
            },
          }}
        >
          <Tab.Screen
            name="Pulse"
            options={{
              tabBarLabel: t("tabs.pulse"),
              tabBarIcon: ({ color, size }) => <Activity color={color} size={size} />,
            }}
          >
            {({ navigation }) => (
              <PulseHomeScreen onJumpToOrders={() => navigation.navigate("Orders")} />
            )}
          </Tab.Screen>

          <Tab.Screen
            name="Orders"
            component={OrdersScreen}
            options={{
              tabBarLabel: t("tabs.orders"),
              tabBarBadge: pulse.pendingConfirmCount > 0 ? pulse.pendingConfirmCount : undefined,
              tabBarIcon: ({ color, size }) => <PackageCheck color={color} size={size} />,
            }}
          />

          <Tab.Screen
            name="Inbox"
            component={InboxScreen}
            options={{
              tabBarLabel: t("tabs.inbox"),
              tabBarBadge: unreadInbox > 0 ? unreadInbox : undefined,
              tabBarIcon: ({ color, size }) => <MessageSquare color={color} size={size} />,
            }}
          />

          <Tab.Screen
            name="Ops"
            component={OpsStoreScreen}
            options={{
              tabBarLabel: t("tabs.ops"),
              tabBarIcon: ({ color, size }) => <Store color={color} size={size} />,
            }}
          />
        </Tab.Navigator>
      </NavigationContainer>

      {toast ? (
        <View
          pointerEvents="none"
          style={[
            styles.toast,
            { backgroundColor: palette.surface, borderColor: palette.primary },
          ]}
        >
          <Text style={{ color: palette.text, fontWeight: "800", fontSize: 13 }}>{toast}</Text>
        </View>
      ) : null}
    </View>
  );
}

function RootRouter() {
  const { palette } = useTheme();
  const { ready, paired, locked } = useAppStore();

  return (
    <>
      <StatusBar style={palette.mode === "dark" ? "light" : "dark"} />
      {!ready ? (
        <View style={[styles.boot, { backgroundColor: palette.bg }]}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : locked ? (
        <LockScreen />
      ) : !paired ? (
        <WelcomePairScreen />
      ) : (
        <MainTabs />
      )}
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider>
          <AppStoreProvider>
            <RootRouter />
          </AppStoreProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  boot: { flex: 1, alignItems: "center", justifyContent: "center" },
  toast: {
    position: "absolute",
    bottom: 78,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.5,
    elevation: 6,
  },
});

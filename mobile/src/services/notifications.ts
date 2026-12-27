import { Platform } from "react-native";

export async function initNotificationChannels(): Promise<void> {
  try {
    const Notifications = await import("expo-notifications");
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("sahelflow-orders", {
        name: "COD Orders",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 220, 120, 220],
        lightColor: "#10B981",
      });
      await Notifications.setNotificationChannelAsync("sahelflow-alerts", {
        name: "SahelShield & Stock Alerts",
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: "#F59E0B",
      });
    }
  } catch {
    // Non-native / test runtime
  }
}

export async function notifyNewCodOrder(params: {
  title: string;
  body: string;
}): Promise<void> {
  try {
    const Notifications = await import("expo-notifications");
    const perms = await Notifications.getPermissionsAsync();
    if (perms.status !== "granted") {
      const asked = await Notifications.requestPermissionsAsync();
      if (asked.status !== "granted") return;
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: params.title,
        body: params.body,
        sound: true,
      },
      trigger: null,
    });
  } catch {
    // Ignore in environments without notification permissions
  }
}

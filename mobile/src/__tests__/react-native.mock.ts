export const Platform = { OS: "android" };
export const Linking = {
  openURL: async (_url: string) => true,
};
export const I18nManager = {
  isRTL: false,
  allowRTL: (_allow: boolean) => {},
  forceRTL: (_force: boolean) => {},
};
export const AppState = {
  currentState: "active",
  addEventListener: (_event: string, _handler: (state: string) => void) => ({
    remove: () => {},
  }),
};

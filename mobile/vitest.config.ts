import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    __DEV__: false,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "react-native": path.resolve(__dirname, "./src/__tests__/react-native.mock.ts"),
      "expo-crypto": path.resolve(__dirname, "./src/__tests__/expo-crypto.mock.ts"),
    },
  },
});

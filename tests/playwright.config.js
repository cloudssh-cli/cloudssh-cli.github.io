import { defineConfig, devices } from "@playwright/test";

const url = "http://127.0.0.1:8123";

export default defineConfig({
  testDir: ".",
  outputDir: "test-results",
  workers: 1,                       // the 3D scene is drawn on the CPU here; two at once only slow each other down
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  webServer: { command: "python3 -m http.server 8123 --bind 127.0.0.1", cwd: "..", url, stdout: "ignore", stderr: "ignore" },
  use: {
    baseURL: url,
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,   // to use a browser you already have
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],   // WebGL2 without a graphics card
    },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
});

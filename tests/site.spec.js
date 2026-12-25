// What a visitor would notice if it broke. No pixel comparisons, and nothing that
// depends on how fast the 3D scene draws.
import { test as base, expect } from "@playwright/test";

// Every test also fails on a console error, an uncaught exception, a missing file,
// or a request to another site (the page promises to make none).
const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const problems = [];
    page.on("console", m => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
    page.on("pageerror", e => problems.push(`exception: ${e.message}`));
    page.on("requestfailed", r => problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
    page.on("response", r => { if (r.status() >= 400) problems.push(`${r.status()}: ${r.url()}`); });
    page.on("request", r => { if (/^http/.test(r.url()) && !r.url().startsWith(baseURL)) problems.push(`third-party request: ${r.url()}`); });
    await use(page);
    expect(problems).toEqual([]);
  },
});

const screen = page => page.locator("#screen");
const inMode = (page, mode) => expect(screen(page)).toHaveAttribute("data-mode", mode);
const selected = page => page.locator("#screen .row.sel");

/** Goes straight to a section. Clicking its link would scroll smoothly, which is slow and can be interrupted. */
const jump = (page, id) => page.locator(`#${id}`).evaluate(e => e.scrollIntoView({ behavior: "instant" }));

/** Scrolls to the terminal and waits until the simulated app has started by itself. */
async function openTerminal(page) {
  await page.goto("/");
  await jump(page, "terminal");
  await inMode(page, "app");
  await expect(screen(page)).toContainText("bastion-01");
}

/** In an SSH session: the shell answers with the machine's name, and exit returns to the list. */
async function checkSession(page, name) {
  await inMode(page, "remote");
  const keys = page.locator("#keys");
  await keys.pressSequentially("hostname");
  await keys.press("Enter");
  await expect(page.locator("#screen .log > div").filter({ hasText: new RegExp(`^${name}$`) })).toHaveCount(1);
  await keys.pressSequentially("exit");
  await keys.press("Enter");
  await inMode(page, "app");
  await expect(selected(page)).toContainText(name);
}

test("page loads with its 3D scene, and every section can be reached", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator("#count")).toHaveText(/^\d+ of 108$/);   // main.js ran to the end
  await expect(page.locator("html")).not.toHaveClass(/flat/);        // WebGL2 started and the shaders compiled
  for (const id of ["fleet", "search", "ssh", "terminal", "install", "cloud"]) {
    await jump(page, id);
    await expect(page.locator("#crumbs [aria-current]")).toHaveText(`<${id}>`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
});

test("links inside the site and the share image exist", async ({ page, request }) => {
  await page.goto("/");
  const dead = await page.locator('a[href^="#"]').evaluateAll(as => as.map(a => a.getAttribute("href")).filter(h => !document.querySelector(h)));
  expect(dead).toEqual([]);
  const image = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect((await request.get(new URL(image).pathname)).status()).toBe(200);
});

test("copy button copies the install command", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  const button = page.locator("#cloud [data-copy^=brew]");
  await button.click();
  await expect(button).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("brew install cloudssh-cli/tap/cloudssh");
});

test("fleet search counts the matching machines", async ({ page }) => {
  await page.goto("/");
  const count = page.locator("#count");
  await page.locator("#q").fill("bastion");
  await expect(count).toHaveText("1 of 108");
  await page.locator("#q").fill("");
  await expect(count).toHaveText("108 of 108");
  await page.locator("#q").fill("no-such-machine");
  await expect(count).toHaveText("0 of 108");
});

test("terminal answers the keyboard", async ({ page }) => {
  await openTerminal(page);
  const keys = page.locator("#keys");
  await expect(selected(page)).toHaveAttribute("data-row", "0");
  await keys.press("ArrowDown");
  await expect(selected(page)).toHaveAttribute("data-row", "1");

  await keys.press("/");
  await keys.pressSequentially("bastion");
  await expect(screen(page)).toContainText("Instances[1/");
  await keys.press("Escape");
  await expect(screen(page)).not.toContainText("[1/");

  for (const [key, crumb] of [["2", "<ecs_clusters>"], ["1", "<ec2_instances>"]]) {
    await keys.press(key);
    await expect(page.locator("#screen .crumb.on")).toHaveText(crumb);
  }
  await keys.press("?");
  await expect(page.locator("#screen .help")).toBeVisible();
  await keys.press("Escape");
  await expect(page.locator("#screen .help")).toHaveCount(0);

  // search for one machine, SSH into it, and come back
  await keys.press("/");
  await keys.pressSequentially("bastion");
  await keys.press("Enter");
  await keys.press("S");
  await expect(page.locator("#screen .dialog")).toContainText("SSH => bastion-01");
  await keys.press("Enter");
  await checkSession(page, "bastion-01");
});

test("terminal works with only the on-screen buttons", async ({ page }) => {
  await openTerminal(page);
  const pad = key => page.locator(`#pad [data-k="${key}"]`).click();
  await pad("ArrowDown");
  await expect(selected(page)).toHaveAttribute("data-row", "1");
  await pad("S");
  await expect(page.locator("#screen .dialog")).toBeVisible();
  await pad("Escape");
  await expect(page.locator("#screen .dialog")).toHaveCount(0);
  await pad("Enter");
  await pad("Enter");
  await inMode(page, "remote");
  await page.keyboard.insertText("exit");      // how phone keyboards type: no key events
  await pad("Enter");
  await inMode(page, "app");
});

test("q never drops the visitor out of the app", async ({ page }) => {
  await openTerminal(page);
  await page.locator("#keys").press("q");
  await page.locator("#keys").press("ArrowDown");
  await inMode(page, "app");
  await expect(selected(page)).toHaveAttribute("data-row", "1");
});

test("the SSH button flies into a session on web-prod-1", async ({ page }) => {
  await page.goto("/");
  await page.locator("#go").click();
  await checkSession(page, "web-prod-1");
});

test.describe("with reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("a rack in the fleet can be picked, and opens that machine", async ({ page, isMobile }) => {
    test.skip(isMobile, "needs a mouse pointer to name the rack first");
    await page.goto("/");
    await page.locator('#crumbs a[href="#fleet"]').click();
    const tag = page.locator('#tags div[style*="opacity: 1"]').first();
    await expect(tag).toBeVisible();
    const box = await tag.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height + 14];   // racks hang just below their label
    await page.mouse.move(x, y);
    const hot = page.locator("#tags .hot");
    await expect(hot).toHaveText(/^ssh /);
    const name = (await hot.textContent()).split(" ")[1];
    await page.mouse.click(x, y);
    await checkSession(page, name);
  });

  test("dragging the fleet turns it and does not open a session", async ({ page, isMobile }) => {
    test.skip(isMobile, "drags with a mouse");
    await page.goto("/");
    await jump(page, "fleet");
    const tag = page.locator('#tags div[style*="opacity: 1"]').first();
    await expect(tag).toBeVisible();
    const box = await tag.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height + 14;
    const before = await page.locator("#tags").innerHTML();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 120, y, { steps: 6 });
    await page.mouse.up();
    await page.mouse.move(5, 400);
    await expect.poll(() => page.locator("#tags").innerHTML()).not.toBe(before);
    await expect(screen(page)).not.toHaveAttribute("data-mode", "remote");
  });

  test("the page and its terminal still work", async ({ page }) => {
    await openTerminal(page);
    await page.locator("#go").click();
    await checkSession(page, "web-prod-1");
  });
});

test("without WebGL2 there is a still picture, and the terminal still works", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === "webgl2" ? null : real.call(this, type, ...rest); };
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/flat/);
  await expect.poll(() => page.locator("#space").evaluate(c => {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const colours = new Set();
    for (let i = 0; i < d.length; i += 4) colours.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]);
    return colours.size;
  }), "the picture is drawn").toBeGreaterThan(10);
  await page.locator("#go").click();
  await checkSession(page, "web-prod-1");
});

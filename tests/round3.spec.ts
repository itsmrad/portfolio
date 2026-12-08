import { expect, test, type Page } from "@playwright/test";

import { collectErrors } from "./helpers";

/**
 * Owner review round 3: WASD in every game (and letters still type), the padlock's open and close, the
 * commit readings as scroll loaders, Redline's layout grid, and the banner's tech glyphs.
 */

async function wake(page: Page) {
  await page.addInitScript(() => localStorage.setItem("sound", "off"));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(async () => {
    await page.mouse.move(700 + Math.random() * 20, 400);
    await expect(page.locator("[data-margin]")).toHaveCount(2, { timeout: 300 });
  }).toPass();
  await page.evaluate(() => document.getElementById("experience")!.scrollIntoView());
}

async function play(page: Page, id: string) {
  const card = page.locator(`[data-arcade-card="${id}"]`);
  await card.getByRole("button", { name: /^Play / }).click();
  const canvas = card.locator("canvas");
  await expect(canvas).toBeFocused();
  // Instantly: the page scrolls smoothly, and a test that compares scrollY must not start mid-scroll.
  await canvas.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
  return { card, canvas, frame: () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL()) };
}

test.describe("controls", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("WASD steers, while the site's a, e, w, d shortcuts and eggs wait; all of them work again after Esc", async ({ page }) => {
    const errors = collectErrors(page);
    await wake(page);
    const game = await play(page, "snake");
    const theme = await page.evaluate(() => document.documentElement.className);
    const before = await game.frame();
    const scroll = await page.evaluate(() => scrollY);
    // D starts the line moving right; W, A, S turn it. None of them is a site shortcut while the game has focus.
    for (const key of ["d", "s", "a", "w", "e"]) await page.keyboard.press(key);
    await expect.poll(game.frame).not.toBe(before);
    expect(await page.evaluate(() => scrollY)).toBe(scroll);
    expect(await page.evaluate(() => document.documentElement.className)).toBe(theme);
    await page.keyboard.press("Escape");
    await expect(game.canvas).toHaveCount(0);
    await page.keyboard.press("d");
    await expect.poll(() => page.evaluate(() => document.documentElement.className)).not.toBe(theme);
    await page.keyboard.press("w");
    await expect.poll(() => page.evaluate(() => Math.abs(document.getElementById("work")!.getBoundingClientRect().top) < 120)).toBe(true);
    expect(errors).toEqual([]);
  });

  test("games that take letters still get W, A, S and D as letters", async ({ page }) => {
    await wake(page);
    await play(page, "words");
    await page.keyboard.type("wasde");
    await page.keyboard.press("Enter");
    await expect(page.locator('section[aria-label="Arcade"] [role=status]')).toContainText(/^W .*, A .*, S .*, D .*, E /);
  });

  test("Enter restarts a finished round, as Space does", async ({ page }) => {
    await wake(page);
    const game = await play(page, "plane");
    const over = game.card.locator('[data-phase="over"]');
    await page.keyboard.press("w");
    await expect(over).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(600);
    await page.keyboard.press("Enter");
    await expect(over).toHaveCount(0);
  });
});

test.describe("the padlock", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const shackle = (page: Page) => page.locator('[data-toy="lock"] path').first();
  const transform = (page: Page) => shackle(page).evaluate((element) => getComputedStyle(element).transform);
  // Keyframe motion only (the press's own small scale transition is not the padlock's motion).
  const motion = (page: Page) =>
    shackle(page).evaluate((element) => element.getAnimations().flatMap((a) => (a instanceof CSSAnimation ? [a.animationName] : [])));

  test("lifts and swings open round its long leg, then closes the same way, as one piece", async ({ page }) => {
    await wake(page);
    const lock = page.locator('[data-toy="lock"]');
    await lock.scrollIntoViewIfNeeded();
    expect(await transform(page)).toBe("none");
    await lock.click();
    await expect(lock.locator("svg")).toHaveAttribute("data-open");
    expect((await motion(page)).join()).toMatch(/unlock/);
    await page.waitForTimeout(700);
    // Open: lifted 5 units and mirrored round the long leg; one path, so it never comes apart.
    expect(await transform(page)).toBe("matrix(-1, 0, 0, 1, 0, -5)");
    await expect(lock.locator("path")).toHaveCount(2);
    await lock.click();
    await expect(lock.locator("svg")).not.toHaveAttribute("data-open");
    expect((await motion(page)).join()).toMatch(/relock/);
    await page.waitForTimeout(700);
    expect(await transform(page)).toBe("matrix(1, 0, 0, 1, 0, 0)");
  });

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("is open or shut at once", async ({ page }) => {
      await wake(page);
      const lock = page.locator('[data-toy="lock"]');
      await lock.scrollIntoViewIfNeeded();
      await lock.click();
      expect(await motion(page)).toEqual([]);
      expect(await transform(page)).toBe("matrix(-1, 0, 0, 1, 0, -5)");
    });
  });
});

test.describe("the commit readings", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const counts = async (page: Page, slug: string) => {
    const byline = page.locator(`#${slug} [data-commit-author]`);
    return {
      value: Number(await byline.getAttribute("data-commit-author")),
      of: Number(await byline.getAttribute("data-commit-total")),
    };
  };

  /** Scroll so the reading is `q` of the way through its loading range (0 starts filling, 1 lands on the value). */
  const at = async (page: Page, slug: string, q: number) => {
    await page.evaluate(
      ({ slug, q }) => {
        const reading = document.querySelector(`[data-ratio="${slug}"]`)!;
        const box = reading.getBoundingClientRect();
        const cover = innerHeight + box.height;
        // Instantly: the page scrolls smoothly, and a test must not read the reading halfway through a scroll.
        scrollTo({ top: box.top + scrollY - innerHeight + (0.1 + 0.3 * q) * cover, behavior: "instant" });
      },
      { slug, q },
    );
    await page.waitForTimeout(250);
    const reading = page.locator(`[data-ratio="${slug}"]`);
    return {
      n: Number(await reading.evaluate((element) => getComputedStyle(element).getPropertyValue("--n"))),
      hit: await reading.getAttribute("data-hit"),
      hits: Number((await reading.getAttribute("data-hits")) ?? 0),
    };
  };

  for (const slug of ["codenaya", "xflow"]) {
    test(`${slug}: fills and counts with the scroll, strikes once per arrival, and runs back`, async ({ page }) => {
      await wake(page);
      const { value, of } = await counts(page, slug);
      expect(value).toBeGreaterThan(0);
      expect(of).toBeGreaterThanOrEqual(value);
      await page.locator(`[data-ratio="${slug}"]`).waitFor({ state: "attached" });
      // From well above its range (so it is armed), counting hits from here.
      const { hits: base } = await at(page, slug, -0.5);
      expect((await at(page, slug, -0.3)).n).toBe(0);
      const half = await at(page, slug, 0.5);
      expect(half.n).toBeGreaterThan(value * 0.3);
      expect(half.n).toBeLessThan(value * 0.7);
      expect(half.hit).toBeNull();
      const landed = await at(page, slug, 1.2);
      expect(landed.n).toBe(value);
      expect(landed.hit).toBe("");
      expect(landed.hits).toBe(base + 1);
      // A small jiggle at the end is not a new arrival.
      await at(page, slug, 0.9);
      expect((await at(page, slug, 1.1)).hits).toBe(base + 1);
      // Back up the page: it empties and re-arms; down again: a second hit.
      const back = await at(page, slug, 0.1);
      expect(back.hit).toBeNull();
      expect(back.n).toBeLessThan(value * 0.2);
      expect((await at(page, slug, 1.2)).hits).toBe(base + 2);
    });
  }

  test("loads the same where CSS scroll-driven animations are missing (Safari before 26, Firefox)", async ({ page }) => {
    // Round 4: the owner's browser showed the end state. Report no support for scroll timelines at all.
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = ((...args: [string, string?]) => (/timeline|view\(/.test(args.join(" ")) ? false : supports(...(args as [string])))) as typeof CSS.supports;
    });
    await wake(page);
    await page.locator('[data-ratio="codenaya"]').waitFor({ state: "attached" });
    const { value } = await counts(page, "codenaya");
    expect(await page.evaluate(() => CSS.supports("animation-timeline: view()"))).toBe(false);
    const { hits: base } = await at(page, "codenaya", -0.5);
    expect((await at(page, "codenaya", -0.3)).n).toBe(0);
    const half = await at(page, "codenaya", 0.5);
    expect(half.n).toBeGreaterThan(value * 0.3);
    expect(half.n).toBeLessThan(value * 0.7);
    const landed = await at(page, "codenaya", 1.2);
    expect(landed).toMatchObject({ n: value, hit: "", hits: base + 1 });
  });

  test("rests with the bar and its tick at the current share of commits", async ({ page }) => {
    await wake(page);
    const reading = page.locator('[data-ratio="codenaya"]');
    await reading.waitFor({ state: "attached" });
    await at(page, "codenaya", 1.3);
    const geometry = await reading.evaluate((element) => {
      const width = element.clientWidth;
      // The first background layer is the bar: its width, as a share of the scale (computed as a percentage or px).
      const size = getComputedStyle(element).backgroundSize.split(",")[0]!.trim().split(" ")[0]!;
      const fill = size.endsWith("%") ? parseFloat(size) / 100 : parseFloat(size) / width;
      const tick = element.querySelector("i")!;
      return { fill, tick: (tick.offsetLeft + tick.offsetWidth / 2) / width };
    });
    const { value, of } = await counts(page, "codenaya");
    expect(geometry.fill).toBeCloseTo(value / of, 2);
    expect(geometry.tick).toBeCloseTo(value / of, 2);
  });

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("stays a still reading with its numbers", async ({ page }) => {
      await wake(page);
      const reading = page.locator('[data-ratio="codenaya"]');
      await reading.scrollIntoViewIfNeeded();
      await expect(reading).not.toHaveAttribute("data-reading");
      const { value, of } = await counts(page, "codenaya");
      await expect(reading).toContainText(`${value} / ${of}`);
    });
  });
});

test.describe("Redline's layout", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("for all eight functions: the cloud stays in the buggy line's row and no code enters the marker column", async ({ page }) => {
    test.setTimeout(300_000);
    const seen = new Map<string, { rows: number; marker: number; top: number }>();
    for (let seed = 1; seen.size < 8 && seed < 15; seed++) {
      await page.addInitScript((seed) => {
        let a = seed;
        Math.random = () => {
          a = (a + 0x6d2b79f5) | 0;
          let t = Math.imul(a ^ (a >>> 15), 1 | a);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }, seed);
      await wake(page);
      await play(page, "redline");
      await page.keyboard.press("s");
      for (let k = 0; k < 5; k++) {
        // Line 1 is never the bug: a wrong pick shows the strike, the cloud and the marker together.
        await page.keyboard.press("1");
        await page.waitForTimeout(500);
        const said = await page.locator('section[aria-label="Arcade"] [role=status]').innerText();
        const measured = await page.locator('[data-arcade-card="redline"] canvas').evaluate((canvas: HTMLCanvasElement) => {
          const probe = document.createElement("canvas").getContext("2d")!;
          const rgb = (css: string) => {
            probe.fillStyle = css;
            probe.fillRect(0, 0, 1, 1);
            return [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)];
          };
          const style = getComputedStyle(canvas);
          const accent = rgb(style.getPropertyValue("--accent") || "red");
          canvas.style.color = "var(--foreground)";
          const ink = rgb(getComputedStyle(canvas).color);
          canvas.style.color = "";
          const k = canvas.width / 240;
          const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
          // Opaque pixels only: what the game never drew is transparent black, which would read as ink in the light theme.
          const near = (i: number, c: number[]) =>
            data[i + 3]! > 160 && Math.abs(data[i]! - c[0]!) + Math.abs(data[i + 1]! - c[1]!) + Math.abs(data[i + 2]! - c[2]!) < 60;
          let top = Infinity;
          let bottom = -Infinity;
          let marker = 0;
          for (let y = Math.round(18 * k); y < Math.round(136 * k); y++)
            for (let x = 0; x < canvas.width; x++) {
              const i = (y * canvas.width + x) * 4;
              if (near(i, accent)) [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
              else if (x >= (240 - 18) * k && near(i, ink)) marker++;
            }
          return { rows: (bottom - top) / k, marker, top: top / k };
        });
        const name = said.split(".")[1]?.trim().slice(0, 24) ?? said;
        seen.set(name, measured);
        await page.keyboard.press("Space");
        await page.waitForTimeout(250);
      }
    }
    console.log("redline layout", JSON.stringify([...seen]));
    expect(seen.size).toBe(8);
    for (const [name, { rows, marker }] of seen) {
      // The cloud and its delta: one row (14 units at most) and its antialiased edge, never the lines above or below.
      expect(rows, name).toBeLessThanOrEqual(15.5);
      expect(marker, name).toBe(0);
    }
  });
});
// The banner's glyphs moved to tests/hero-glyphs.spec.ts (round 4).

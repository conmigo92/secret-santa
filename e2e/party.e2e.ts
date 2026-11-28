import { expect, test } from "@playwright/test";

test("Most Likely To votes sync on the host and both guests", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const samContext = await browser.newContext();
  const noorContext = await browser.newContext();
  const host = await hostContext.newPage();
  const sam = await samContext.newPage();
  const noor = await noorContext.newPage();

  await host.goto("awards/");
  await expect(host.getByRole("button", { name: "Start awards" })).toBeVisible();
  await host.getByRole("button", { name: "Play on everyone's phone" }).click();
  await host.getByLabel("Your name").fill("Emma");
  await host.getByRole("button", { name: "Host a room" }).click();
  const code = (await host.getByTestId("room-code").innerText()).replace(/\s/g, "");
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
  await host.screenshot({ path: "/opt/cursor/artifacts/party-awards-room.png" });

  await sam.goto(`awards/?room=${code}`);
  await sam.getByLabel("Your name").fill("Sam");
  await sam.getByRole("button", { name: "Join room" }).click();
  await noor.goto(`awards/?room=${code}`);
  await noor.getByLabel("Your name").fill("Noor");
  await noor.getByRole("button", { name: "Join room" }).click();
  await expect(host.getByTestId("peers")).toContainText("Sam");
  await expect(host.getByTestId("peers")).toContainText("Noor");
  await expect(sam.getByTestId("peers")).toContainText("Emma");

  await host.getByLabel("Awards").fill("1");
  await host.getByRole("button", { name: "Start awards" }).click();
  await expect(host.getByRole("heading", { level: 2, name: /Most likely to/ })).toBeVisible();
  await expect(noor.getByRole("heading", { level: 2, name: /Most likely to/ })).toBeVisible();
  await host.getByRole("button", { name: "Sam", exact: true }).click();
  await noor.getByRole("button", { name: "Sam", exact: true }).click();
  await expect(sam.locator("[data-score='Sam']")).toHaveText("2");
  await expect(host.locator("[data-score='Sam']")).toHaveText("2");
  await sam.locator("[data-testid='live']").scrollIntoViewIfNeeded();
  await sam.screenshot({ path: "/opt/cursor/artifacts/party-awards-live.png" });

  await sam.getByRole("button", { name: "Emma", exact: true }).click();
  await expect(host.getByTestId("award-board").locator("[data-winner='Sam']")).toHaveCount(1);
  await expect(sam.getByTestId("award-board").locator("[data-winner='Sam']")).toHaveCount(1);
  await expect(noor.getByTestId("award-board").locator("[data-winner='Sam']")).toHaveCount(1);
  await host.screenshot({ path: "/opt/cursor/artifacts/party-awards-results.png" });

  await hostContext.close();
  await samContext.close();
  await noorContext.close();
});

test("Ugly Sweater votes stay hidden until the host reveals them on every phone", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const samContext = await browser.newContext();
  const noorContext = await browser.newContext();
  const host = await hostContext.newPage();
  const sam = await samContext.newPage();
  const noor = await noorContext.newPage();

  await host.goto("sweater/");
  await expect(host.getByRole("button", { name: "Start voting" })).toBeVisible();
  await host.getByRole("button", { name: "Play on everyone's phone" }).click();
  await host.getByLabel("Your name").fill("Emma");
  await host.getByRole("button", { name: "Host a room" }).click();
  const code = (await host.getByTestId("room-code").innerText()).replace(/\s/g, "");

  await sam.goto(`sweater/?room=${code}`);
  await sam.getByLabel("Your name").fill("Sam");
  await sam.getByRole("button", { name: "Join room" }).click();
  await noor.goto(`sweater/?room=${code}`);
  await noor.getByLabel("Your name").fill("Noor");
  await noor.getByRole("button", { name: "Join room" }).click();
  await expect(host.getByTestId("peers")).toContainText("Noor");

  await host.getByRole("button", { name: "Start voting" }).click();
  await expect(sam.locator("#pick-ugliest")).toBeVisible();
  await expect(noor.locator("#pick-ugliest")).toBeVisible();
  await vote(host, "Sam");
  await vote(sam, "Noor");
  await vote(noor, "Emma");
  await expect(sam.getByText("Waiting for the host to reveal.")).toBeVisible();
  await expect(sam.getByTestId("winners")).toHaveCount(0);

  await host.getByRole("button", { name: "Reveal winners" }).click();
  await expect(host.getByTestId("winners")).toContainText("Emma");
  await expect(sam.getByTestId("winners")).toContainText("Sam");
  await expect(noor.getByTestId("winners")).toContainText("Noor");
  await noor.screenshot({ path: "/opt/cursor/artifacts/party-sweater-results.png" });

  await hostContext.close();
  await samContext.close();
  await noorContext.close();
});

async function vote(page: import("@playwright/test").Page, name: string): Promise<void> {
  await page.locator("#pick-ugliest").selectOption({ label: name });
  await page.locator("#pick-creative").selectOption({ label: name });
  await page.locator("#pick-festive").selectOption({ label: name });
  await page.getByRole("button", { name: "Lock vote" }).click();
}

import { randomUUID } from "node:crypto";
import type { AlertQueryDefinition } from "../../server/dist/server/src/schemaConfig";
import type { TestDeployment } from "../../server/dist/server/src/testing";
import { expect, test, type Locator } from "./utils/fixtures";
import type { PageWIds } from "./utils/utils";

export const testAlertFunctions = async ({
  page,
  deployment,
}: {
  page: PageWIds;
  deployment: TestDeployment;
}) => {
  const admin = await deployment.connectProjectAs("admin");
  const alice = await deployment.connectProjectAs("alice");
  const outsider = await deployment.connectProjectAs("outsider");
  const db = admin.db;
  const adminId = admin.auth.user!.id;
  const preview = admin.methods!.previewAlert!;
  const sendTest = admin.methods!.sendTestAlert!;
  const definition: AlertQueryDefinition = {
    query: {
      table: "records",
      filter: { $and: [] },
      select: ["id", "title"],
      orderBy: { id: 1 },
    },
    template: {
      title: "Alert test preview",
      body: "{{rows.0.title}}",
      data: {},
    },
    deduplicate: { key: ["id"], for: "24h" },
  };
  const alert = await db.alerts!.insert!(
    {
      name: "Test alert functions",
      enabled: false,
      user_filter: { id: alice.auth.user!.id },
      channels: ["test"],
      schedule: { cron: "0 0 1 1 *", timezone: "UTC" },
      definition,
    },
    { returning: "*" },
  );

  await test.step("Alert functions expose JSONB lookups and preview without deliveries", async () => {
    expect(admin.methodSchema!.previewAlert!.inputSchema).toMatchObject({
      alertId: { type: "ValueLookup", table: "alerts", column: "id" },
      recipientId: { type: "ValueLookup", table: "users", column: "id" },
    });
    expect(admin.methodSchema!.sendTestAlert!.inputSchema).toMatchObject({
      alertId: { type: "ValueLookup", table: "alerts", column: "id" },
      channel: { type: "ValueLookup", table: "alerts_channels", column: "id" },
    });
    expect(admin.methodSchema!.previewAlert!.function_options).toMatchObject({
      output: "markdownContent",
      action: { defaultValue: { text: "Preview", icon: "EyeOutline" } },
    });
    expect(admin.methodSchema!.sendTestAlert!.function_options).toMatchObject({
      output: "markdownContent",
      action: {
        defaultValue: {
          text: "Send test",
          icon: "SendCheckOutline",
          variant: "faded",
          cardPlacement: "header",
        },
      },
    });
    expect(alice.methods?.previewAlert).toBeUndefined();
    expect(alice.methods?.sendTestAlert).toBeUndefined();
    expect(await preview({ alertId: alert.id })).toEqual({
      markdownContent: `## ${definition.template.title}\n\nAdmin evidence`,
    });
    const alicePreview = await preview({
      alertId: alert.id,
      recipientId: alice.auth.user!.id,
    });
    expect(alicePreview).toEqual({
      markdownContent: expect.stringContaining("Alice"),
    });
    expect(alicePreview).toEqual({
      markdownContent: expect.not.stringContaining("Admin evidence"),
    });
    expect(
      await preview({ alertId: alert.id, recipientId: outsider.auth.user!.id }),
    ).toEqual({ markdownContent: "No matching items to notify" });
    await expect(preview({ alertId: randomUUID() })).rejects.toBeTruthy();
    await expect(
      preview({ alertId: alert.id, recipientId: randomUUID() }),
    ).rejects.toBeTruthy();
    await expect(
      sendTest({ alertId: alert.id, channel: "retired" }),
    ).rejects.toBeTruthy();
    await expect(
      sendTest({ alertId: alert.id, channel: "secondary" }),
    ).rejects.toBeTruthy();
    const callback = await db.alerts!.findOne!({ config_key: "custom" });
    const callbackPreview = await preview({ alertId: callback!.id });
    expect(callbackPreview).toEqual({
      markdownContent: expect.stringContaining("## Custom callback\n\n"),
    });
    expect(callbackPreview).toEqual({
      markdownContent: expect.stringContaining("Alice <evidence>"),
    });
    await db.alerts!.update!(
      { id: alert.id },
      {
        definition: {
          ...definition,
          query: { ...definition.query, select: ["secret"] },
        },
      },
    );
    await expect(
      preview({ alertId: alert.id, recipientId: alice.auth.user!.id }),
    ).rejects.toBeTruthy();
    await db.alerts!.update!({ id: alert.id }, { definition });
    expect(await db.alerts_deliveries!.count!()).toBe(0);
    expect(await db.sent!.count!()).toBe(0);
  });

  await test.step("Alert cards preview a selected user and send a disabled alert to the caller", async () => {
    await page.getByRole("button", { name: "Alerts", exact: true }).click();
    const alertsPanel = page.getByTestId("Alerts");
    const alertsHeader = alertsPanel.getByTestId("Popup.header");
    await expect(
      alertsHeader.getByRole("heading", { name: "Alerts", exact: true }),
    ).toBeVisible();
    const tabs = alertsHeader.locator(".SegmentedToggle").filter({
      hasText: "Rules",
    });
    await expect(tabs).toHaveCSS("display", "flex");
    await expect(tabs).toHaveCSS("flex-direction", "row");
    await alertsHeader
      .getByRole("button", { name: "Rules", exact: true })
      .click();
    await test.step("Alert list controls render in the popup header", async () => {
      await expect(
        alertsHeader.getByRole("status", { name: "Record count" }),
      ).toHaveText(String(await db.alerts!.count!()));
      await expect(
        alertsHeader.getByRole("button", { name: "Add", exact: true }),
      ).toBeVisible();
      await alertsHeader.getByTestId("SmartCardList.toggleFilterBar").click();
      await expect(alertsHeader.locator(".SmartSearch input")).toBeVisible();
      const sortButton = alertsHeader.getByRole("button", {
        name: "Sort by...",
        exact: true,
      });
      await expect(sortButton).toBeVisible();
      await expect(sortButton).toHaveText("");
      await expect(sortButton.locator("svg")).toBeVisible();
      await expect(
        alertsPanel.locator(".SmartCardList .SmartSearch input"),
      ).toHaveCount(0);
    });
    const card = alertsPanel
      .locator(".SmartCard")
      .filter({ hasText: "Test alert functions" });
    await test.step("Alert rule headers keep their popup anchor connected", async () => {
      await expectAlertCardDetails(page, card);
    });
    await card.getByRole("button", { name: "Preview", exact: true }).click();
    const popup = page.getByTestId("ActionPopup");
    await popup.getByRole("button", { name: "Show more", exact: true }).click();
    await popup.locator("fieldset button.select-button").first().click();
    await page
      .getByTestId("SearchList.List")
      .locator(`[data-key="${alice.auth.user!.id}"]`)
      .click();
    await popup.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(
      popup.getByLabel("Action result").getByRole("heading", {
        name: definition.template.title,
      }),
    ).toBeVisible();
    await expect(popup.getByLabel("Action result")).toContainText("Alice");
    await expect(popup.getByLabel("Action result")).not.toContainText(
      "Admin evidence",
    );
    await popup.getByTestId("Popup.close").click();
    const sendTestButton = card
      .locator(".SmartCardHeader")
      .locator("..")
      .getByRole("button", { name: "Send test", exact: true });
    await expect(sendTestButton).toHaveText("Send test");
    await expect(sendTestButton).toHaveClass(/btn-faded/);
    await expect(sendTestButton.locator("svg")).toBeVisible();
    await sendTestButton.click();
    /* Empty lookups offer selectable suggestions without typing. */
    const channelLookup = popup
      .locator("fieldset button.select-button")
      .first();
    const channelOptions = page
      .getByTestId("Popup.content")
      .last()
      .getByTestId("SearchList.List");
    await channelLookup.click();
    await test.step("Channel suggestions close on clickaway without closing Send test", async () => {
      await expect(channelOptions).toBeVisible();
      await page
        .locator("#modal-root > div")
        .last()
        .getByTestId("ClickCatchOverlay")
        .click({ position: { x: 5, y: 5 } });
      await expect(channelOptions).toBeHidden();
      await expect(popup).toBeVisible();
      await expect(channelLookup).toHaveText("Select...");
      await channelLookup.click();
    });
    await channelOptions.locator('[data-key="test"]').click();
    await test.step("Test sends report missing data without queuing a delivery", async () => {
      await db.alerts!.update!(
        { id: alert.id },
        {
          definition: {
            ...definition,
            query: {
              ...definition.query,
              filter: { $and: [{ fieldName: "id", type: "=", value: -1 }] },
            },
          },
        },
      );
      try {
        await popup
          .getByRole("button", { name: "Send test", exact: true })
          .click();
        await expect(popup).toContainText(
          "Cannot send test alert: no matching items to notify",
        );
        expect(await db.alerts_deliveries!.count!()).toBe(0);
        expect(await db.sent!.count!()).toBe(0);
      } finally {
        await db.alerts!.update!({ id: alert.id }, { definition });
      }
    });
    await popup.getByRole("button", { name: "Send test", exact: true }).click();
    await expect(
      popup.getByLabel("Action result").getByRole("heading", {
        name: "Test alert queued",
      }),
    ).toBeVisible();
    await popup.getByTestId("Popup.close").click();
    await alertsPanel.getByTestId("Popup.close").click();
    await expect
      .poll(() =>
        db.alerts_deliveries!.count!({ alert_id: alert.id, outcome: "sent" }),
      )
      .toBe(1);
    const delivery = await db.alerts_deliveries!.findOne!({
      alert_id: alert.id,
    });
    expect(delivery).toMatchObject({
      user_id: adminId,
      is_test: true,
      deduplication_keys: null,
    });
    expect(await db.sent!.findOne!({ id: delivery!.id })).toMatchObject({
      recipient: adminId,
      title: "[TEST] Alert test preview",
      body: "Admin evidence",
    });
    expect(await db.alerts!.findOne!({ id: alert.id })).toMatchObject({
      enabled: false,
    });
    await test.step("Delivery history cards have borders and retain their popup anchor", async () => {
      await page.getByRole("button", { name: "Alerts", exact: true }).click();
      await alertsHeader
        .getByRole("button", { name: "Delivery history", exact: true })
        .click();
      await expectAlertCardDetails(
        page,
        alertsPanel.locator(".SmartCard").first(),
      );
      await alertsPanel.getByTestId("Popup.close").click();
    });
  });

  await test.step("Test sends neither suppress normal deliveries nor get suppressed by them", async () => {
    await db.alerts!.update!(
      { id: alert.id },
      {
        enabled: true,
        user_filter: { id: adminId },
        schedule: { cron: "* * * * * *", timezone: "UTC" },
      },
    );
    try {
      await expect
        .poll(
          () =>
            db.alerts_deliveries!.count!({
              alert_id: alert.id,
              is_test: false,
              outcome: "sent",
            }),
          { timeout: 15_000 },
        )
        .toBe(1);
      await expect
        .poll(
          () =>
            db.alerts_deliveries!.count!({
              alert_id: alert.id,
              is_test: false,
              outcome: "skipped",
            }),
          { timeout: 15_000 },
        )
        .toBeGreaterThan(0);
      await sendTest({ alertId: alert.id, channel: "test" });
      await expect
        .poll(
          () =>
            db.alerts_deliveries!.count!({
              alert_id: alert.id,
              is_test: true,
              outcome: "sent",
            }),
          { timeout: 15_000 },
        )
        .toBe(2);
      expect(await preview({ alertId: alert.id })).toEqual({
        markdownContent: expect.stringContaining("Admin evidence"),
      });
    } finally {
      await db.alerts!.update!({ id: alert.id }, { enabled: false });
    }
  });
};

const expectAlertCardDetails = async (page: PageWIds, card: Locator) => {
  await expect(card).toHaveCSS("border-inline-width", "0px");
  const headerButton = card.locator(".SmartCardHeader button").first();
  const anchor = await headerButton.evaluateHandle((button) => button);
  try {
    await headerButton.click();
    const details = page.locator(".DetailedCardPopup");
    await expect(details.locator(".SmartCardHeader")).toBeVisible();
    expect(await anchor.evaluate((button) => button.isConnected)).toBe(true);
    await details.getByTestId("Popup.close").click();
    await expect(details).toBeHidden();
    expect(await anchor.evaluate((button) => button.isConnected)).toBe(true);
  } finally {
    await anchor.dispose();
  }
};

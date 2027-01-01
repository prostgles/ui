import { envNames } from "../../../common/envNames";
import { USER_TYPES } from "../../../common/authTypesAndConstants";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { expect, test } from "./fixtures";

test("Component previews preserve button heights, filters and JSONB interactions", async ({
  page,
}) => {
  test.skip(!!process.env[envNames.onlyVideo], "Only recording videos");
  const configId = "component-list-e2e";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({ id: configId, tableConfig: {} }),
    logPath: test.info().outputPath("component-list-server.log"),
  });
  try {
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(`${deployment.endpoint}/component-list`);
    await expect(page.locator("body")).toContainText(
      "All button heights match for loading state.",
    );

    /* Global controls update all previews; individual filters remain editable. */
    const filterExamples = page.locator("[data-filter-example]");
    await expect(filterExamples).toHaveCount(48);
    const expandedFilters = filterExamples.getByTestId("FilterWrapper");
    const conditionCount = await expandedFilters.count();
    expect(conditionCount).toBeGreaterThan(0);
    await expect(expandedFilters.first()).toHaveCSS("border-width", "1px");
    await expect(expandedFilters.first()).toHaveCSS("border-radius", "8px");

    /* Opening suggestions keeps the search input at the filter row's height. */
    const searchFilter = filterExamples
      .locator(".FilterWrapper.variant-row")
      .filter({ has: page.locator(".SmartSearch") })
      .first();
    const searchInput = searchFilter.getByTestId("SearchList.Input");
    const filterInputHeight = await searchFilter
      .locator(".FilterWrapper_Children")
      .evaluate((element) => getComputedStyle(element).height);
    await expect(searchInput).toHaveCSS("height", filterInputHeight);
    await searchInput.click();
    await expect(searchFilter.getByTestId("SearchList.List")).toBeVisible();
    await expect(searchInput).toHaveCSS("height", filterInputHeight);
    await page
      .getByTestId("ClickCatchOverlay")
      .click({ position: { x: 0, y: 0 } });
    await expect(searchFilter.getByTestId("SearchList.List")).toHaveCount(0);
    await expect(searchInput).toHaveCSS("height", filterInputHeight);

    /* Expanded lists stay flush; range inputs wrap only when space is limited. */
    const listFilter = page.locator('[data-filter-example="Long list"]');
    const firstListItem = listFilter.getByRole("option").first();
    await expect(firstListItem).toHaveCSS("border-radius", "0px");
    await expect(firstListItem.locator(".LABELWRAPPER span")).toHaveCSS(
      "font-size",
      "14px",
    );
    await expect(listFilter.locator(".ListFilter")).toHaveCSS("margin", "0px");
    await expect(listFilter.locator(".SearchList_InputWrapper")).toHaveCSS(
      "border-radius",
      "0px",
    );

    /* Toggle-all icons describe the action; unchecked filter rows are muted. */
    const toggleAll = listFilter.getByTestId("SearchList.toggleAll");
    const checkedListItems = listFilter.locator(
      '[role="option"] input:checked',
    );
    await expect(toggleAll).toHaveAttribute("title", "Deselect all");
    const deselectAllIcon = await toggleAll.locator("path").getAttribute("d");
    await firstListItem.click();
    await expect(checkedListItems).toHaveCount(5);
    await expect(firstListItem.locator(".ROWINNER")).toHaveCSS(
      "opacity",
      "0.75",
    );
    await expect(toggleAll).toHaveAttribute("title", "Select all");
    await expect(toggleAll.locator("path")).not.toHaveAttribute(
      "d",
      deselectAllIcon!,
    );
    const selectAllIcon = await toggleAll.locator("path").getAttribute("d");
    await toggleAll.click();
    await expect(checkedListItems).toHaveCount(6);
    await expect(firstListItem.locator(".ROWINNER")).toHaveCSS("opacity", "1");
    await expect(toggleAll.locator("path")).toHaveAttribute(
      "d",
      deselectAllIcon!,
    );
    await toggleAll.click();
    await expect(checkedListItems).toHaveCount(0);
    await expect(listFilter.getByTestId("FilterWrapper")).not.toHaveAttribute(
      "data-filter-disabled",
    );
    await expect(listFilter.getByTestId("SearchList.Input")).toBeFocused();
    await expect(toggleAll).toHaveAttribute("title", "Select all");
    await expect(toggleAll.locator("path")).toHaveAttribute(
      "d",
      selectAllIcon!,
    );
    await toggleAll.click();
    await expect(checkedListItems).toHaveCount(6);

    /* New list filters and clearing their final value keep the input active. */
    const joinedExample = page.locator(
      '[data-filter-example="$existsJoined · single condition"]',
    );
    const singleJoinedFilter = joinedExample.getByTestId("FilterWrapper");
    const joinedFilterActions = singleJoinedFilter.locator(
      ".PopupMenu_triggerWrapper",
    );
    await page.getByRole("heading").first().hover();
    await expect(joinedFilterActions).toHaveCSS("opacity", "0");
    await singleJoinedFilter.hover();
    await expect(joinedFilterActions).toHaveCSS("opacity", "1");
    await expect(joinedExample.getByTestId("JoinedFilterControl")).toHaveCount(
      0,
    );
    await expect(
      singleJoinedFilter.getByTestId("FilterWrapper_Field"),
    ).toHaveText("Examples.status");
    await singleJoinedFilter
      .locator("input[type=text]")
      .fill("Updated joined preview");
    await expect(singleJoinedFilter.locator("input[type=text]")).toHaveValue(
      "Updated joined preview",
    );
    await singleJoinedFilter.getByTestId("FilterWrapper.typeSelect").click();
    await page.locator('[role="option"][data-key="not null"]').click();
    await expect(
      singleJoinedFilter.getByTestId("FilterWrapper.typeSelect"),
    ).toHaveText("is not null");
    await singleJoinedFilter.getByTestId("FilterWrapper.typeSelect").click();
    await page.locator('[role="option"][data-key="="]').click();
    await joinedExample.getByTitle("Add condition or group").click();
    const addJoinedFilterMenu = page.getByTestId("Popup.content");
    await expect(addJoinedFilterMenu.getByRole("button")).toHaveCount(2);
    await addJoinedFilterMenu
      .getByTitle("Add condition", { exact: true })
      .click();
    const addFilterPopup = page.getByTestId("SmartAddFilter");
    const columnSearch = addFilterPopup.getByTestId("SearchList.Input");
    const columnOptions = addFilterPopup.getByRole("option");
    await columnSearch.fill("missing column");
    await expect(columnOptions).toHaveCount(0);
    await columnSearch.fill("TUS");
    await expect(columnOptions).toHaveCount(1);
    await expect(columnOptions).toHaveAttribute("data-key", "status");
    await columnOptions.click();
    await expect(
      joinedExample.getByTestId("JoinedFilterControl"),
    ).toBeVisible();
    const addedListFilter = joinedExample.getByTestId("FilterWrapper").last();
    const addedListInput = addedListFilter.getByTestId("SearchList.Input");
    await expect(addedListFilter).not.toHaveAttribute("data-filter-disabled");
    await expect(addedListInput).toBeFocused();
    const addedListItem = addedListFilter.getByRole("option").first();
    await addedListItem.click();
    await expect(addedListItem.locator("input")).toBeChecked();
    await addedListItem.click();
    await expect(addedListItem.locator("input")).not.toBeChecked();
    await expect(addedListFilter).not.toHaveAttribute("data-filter-disabled");
    await expect(addedListInput).toBeFocused();
    await addedListFilter.getByTestId("FilterWrapper.deleteFilter").click();
    await expect(joinedExample.getByTestId("JoinedFilterControl")).toHaveCount(
      0,
    );
    await joinedExample.getByTitle("Add condition or group").click();
    await addJoinedFilterMenu.getByTitle("Add group", { exact: true }).click();
    await expect(joinedExample.getByTestId("GroupedFilterControl")).toHaveCount(
      2,
    );
    await joinedExample.getByTitle("Delete group", { exact: true }).click();
    await expect(joinedExample.getByTestId("JoinedFilterControl")).toHaveCount(
      0,
    );

    for (const label of [
      "amount · between ($between)",
      "Date range",
      "Timestamp range",
    ]) {
      const rangeFilter = page
        .locator(`[data-filter-example="${label}"]`)
        .getByTestId("FilterWrapper");
      const inputs = rangeFilter.locator("input");
      await expect(inputs).toHaveCount(2);
      await expect(inputs.first()).toHaveCSS("height", "30px");
      await expect
        .poll(() =>
          inputs.evaluateAll(
            ([min, max]) =>
              min?.getBoundingClientRect().top ===
              max?.getBoundingClientRect().top,
          ),
        )
        .toBe(true);
      await rangeFilter.evaluate((filter) => {
        filter.style.maxWidth = "200px";
      });
      await expect
        .poll(() =>
          inputs.evaluateAll(
            ([min, max]) =>
              !!min &&
              !!max &&
              min.getBoundingClientRect().bottom <=
                max.getBoundingClientRect().top,
          ),
        )
        .toBe(true);
      await rangeFilter.evaluate((filter) => {
        filter.style.maxWidth = "100%";
      });
    }
    const nestedGroup = page
      .locator('[data-filter-example="Nested groups"]')
      .getByTestId("GroupedFilterControl")
      .nth(1);
    await expect
      .poll(() =>
        nestedGroup.evaluate(
          (group) =>
            group.clientWidth <=
            Math.max(
              ...Array.from(
                group.children,
                (child) => child.getBoundingClientRect().width,
              ),
            ) +
              1,
        ),
      )
      .toBe(true);
    const nullFilter = page
      .locator('[data-filter-example="status · is null (null)"]')
      .getByTestId("FilterWrapper");
    await expect
      .poll(() =>
        nullFilter.evaluate(
          (filter) => filter.clientWidth < filter.parentElement!.clientWidth,
        ),
      )
      .toBe(true);
    await page
      .getByRole("button", { name: "Minimise all", exact: true })
      .click();
    await expect(expandedFilters).toHaveCount(0);
    await expect(
      filterExamples.locator(".FilterWrapper_MinimisedRoot"),
    ).toHaveCount(conditionCount);
    await expect(
      filterExamples.locator(".FilterWrapper_MinimisedRoot").first(),
    ).toHaveCSS("border-width", "1px");
    await page.getByRole("button", { name: "Expand all", exact: true }).click();
    await expect(expandedFilters).toHaveCount(conditionCount);
    const textExample = page.locator(
      '[data-filter-example="status · ilike ($ilike)"]',
    );
    await textExample.locator("input[type=text]").fill("Updated preview");
    await expect(textExample.locator("input[type=text]")).toHaveValue(
      "Updated preview",
    );
    await expect(textExample.locator(".form-field")).toHaveCSS("opacity", "1");
    await textExample.getByTestId("FilterWrapper_Field").click();
    const minimisedFilter = textExample.locator(".FilterWrapper_MinimisedRoot");
    await expect(minimisedFilter).toContainText("Updated preview");
    await minimisedFilter
      .getByRole("button", { name: "Disable filter" })
      .click();
    await expect(minimisedFilter).toHaveAttribute(
      "data-filter-disabled",
      "true",
    );
    await minimisedFilter
      .getByRole("button", { name: "Enable filter" })
      .press("Space");
    await expect(minimisedFilter).not.toHaveAttribute("data-filter-disabled");
    await minimisedFilter.getByText("Updated preview").click();
    await expect(textExample.getByTestId("FilterWrapper")).toBeVisible();
    await textExample
      .getByRole("button", { name: "Disable filter", exact: true })
      .click();
    await expect(
      textExample.getByRole("button", { name: "Enable filter", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Reset all", exact: true }).click();
    await expect(textExample.locator("input[type=text]")).toHaveValue("Active");

    await test.step("JSONB previews edit local values and reset nested controls", async () => {
      const jsonbExamples = page.locator("#jsonb");
      await expect(jsonbExamples.locator("[data-jsonb-example]")).toHaveCount(
        59,
      );
      await expect(jsonbExamples).not.toContainText("Schema not suitable");
      const stringExample = jsonbExamples.locator(
        '[data-jsonb-example="string"]',
      );
      await stringExample.locator("input").fill("Edited JSONB preview");
      await stringExample.locator("summary").click();
      await expect(stringExample.getByLabel("Current value")).toHaveText(
        '"Edited JSONB preview"',
      );

      /* Numeric spellings normalize to numbers; an empty field stays empty. */
      const numberExample = jsonbExamples.locator(
        '[data-jsonb-example="number"]',
      );
      await numberExample.locator("summary").click();
      for (const [input, expectedValue] of [
        ["1.50", "1.5"],
        ["1e3", "1000"],
        ["-0", "0"],
        ["", '""'],
      ] as const) {
        await numberExample.getByRole("spinbutton").fill(input);
        await expect(numberExample.getByLabel("Current value")).toHaveText(
          expectedValue,
        );
      }

      const requiredExample = jsonbExamples.locator(
        '[data-jsonb-example="Required · empty"]',
      );
      await expect(
        requiredExample.getByText("Required", { exact: true }),
      ).toBeVisible();
      await jsonbExamples
        .getByRole("button", { name: "Hide errors", exact: true })
        .click();
      await expect(
        requiredExample.getByText("Required", { exact: true }),
      ).toHaveCount(0);
      await jsonbExamples
        .getByRole("button", { name: "Hide labels", exact: true })
        .click();
      await expect(stringExample.locator("input")).toHaveAttribute(
        "placeholder",
        "string",
      );
      await jsonbExamples
        .getByRole("button", { name: "Show labels", exact: true })
        .click();

      const objectExample = jsonbExamples.locator(
        '[data-jsonb-example="Object · nested and optional fields"]',
      );
      await objectExample
        .getByRole("button", { name: "Show more", exact: true })
        .click();
      await expect(
        objectExample.getByLabel("notes", { exact: true }),
      ).toBeVisible();
      const arrayExample = jsonbExamples.locator(
        '[data-jsonb-example="Array of · primitives"]',
      );
      await arrayExample
        .getByTitle("Remove element", { exact: true })
        .first()
        .click();
      await expect(
        arrayExample.locator(".JSONBSchemaArray_ItemsList > li"),
      ).toHaveCount(1);
      await jsonbExamples
        .getByRole("button", { name: "Reset JSONB controls", exact: true })
        .click();
      await expect(stringExample.locator("input")).toHaveValue("Example text");
      await expect(
        objectExample.getByLabel("notes", { exact: true }),
      ).toHaveCount(0);
      await expect(
        arrayExample.locator(".JSONBSchemaArray_ItemsList > li"),
      ).toHaveCount(2);
    });

    await test.step("JSONB lookups use state database rows and metadata", async () => {
      const { db, auth } = await deployment.connectStateAs("admin");
      const stateUser = await db.users!.findOne({ id: auth.user!.id });
      if (!stateUser)
        throw new Error("Expected an admin in the state database");
      const valueLookup = page.locator(
        '[data-jsonb-example="ValueLookup · filtered"]',
      );
      await valueLookup.scrollIntoViewIfNeeded();
      const lookupPopup = page.getByTestId("Popup.content");
      const incompleteRow = page.locator(
        '[data-jsonb-example="RowLookup · incomplete key"]',
      );
      await page
        .getByRole("button", { name: "Show errors", exact: true })
        .click();
      await expect(incompleteRow).toContainText("Incomplete primary key");
      await incompleteRow.locator("button.select-button").click();
      await lookupPopup.getByText(stateUser.username, { exact: true }).click();
      await expect(incompleteRow).not.toContainText("Incomplete primary key");
      await incompleteRow.locator("summary").click();
      await expect(incompleteRow.getByLabel("Current value")).toHaveText(
        JSON.stringify({ id: stateUser.id }, null, 2),
      );
      /* The configured filter has a single match, even when other users exist. */
      await expect(valueLookup.locator("button.select-button")).toHaveText(
        stateUser.username,
      );
      await valueLookup.locator("summary").click();
      await expect(valueLookup.getByLabel("Current value")).toHaveText(
        JSON.stringify(stateUser.username),
      );

      const selectLookup = page.locator(
        '[data-jsonb-example="ValueLookup[] · select"]',
      );
      await selectLookup.locator("button.select-button").first().click();
      await expect(
        page.locator('[role="option"][data-key="admin"]'),
      ).toBeVisible();
      await page.locator('[role="option"][data-key="admin"]').click();
      await page.keyboard.press("Escape");
      await selectLookup.locator("summary").click();
      await expect(selectLookup.getByLabel("Current value")).toHaveText("[]");

      for (const label of [
        "ValueLookup · title",
        "ValueLookup[] · title",
        "RowLookup · title",
        "RowLookup",
        "RowLookup[]",
      ]) {
        await expect(
          page
            .locator(`[data-jsonb-example="${label}"]`)
            .locator("button.select-button"),
        ).toHaveText(stateUser.username);
      }

      const tableLookup = page.locator('[data-jsonb-example="TableLookup"]');
      await tableLookup.locator("button.select-button").click();
      await page.locator('[role="option"][data-key="connections"]').click();
      await tableLookup.locator("summary").click();
      await expect(tableLookup.getByLabel("Current value")).toHaveText(
        '"connections"',
      );

      /* Large lookups search titles and retain selections outside the first results. */
      const lookupUsers = await db.users!.insertMany(
        Array.from({ length: 25 }, (_, index) => ({
          username: `jsonb-lookup-user-${index.toString().padStart(2, "0")}`,
          type: USER_TYPES.PUBLIC,
          password: "",
        })),
        { returning: { id: 1, username: 1 } },
      );
      const [selectedUser, secondSelectedUser] = lookupUsers.slice(-2);
      if (!selectedUser || !secondSelectedUser)
        throw new Error("Expected two seeded lookup users");
      await page.reload();
      for (const label of [
        "ValueLookup · title",
        "ValueLookup[] · title",
        "RowLookup",
        "RowLookup[]",
      ]) {
        const lookupExample = page.locator(`[data-jsonb-example="${label}"]`);
        const lookupButton = lookupExample.locator("button.select-button");
        const isArray = label.includes("[]");
        const selectedUsers =
          isArray ? [selectedUser, secondSelectedUser] : [selectedUser];
        await lookupButton.click();
        const lookupSearch = lookupPopup.getByTestId("SearchList.Input");
        await expect(lookupSearch).toBeVisible();
        /* Multiple searches within one open dropdown retain each selection. */
        for (const userToSelect of selectedUsers) {
          await lookupSearch.fill(userToSelect.username);
          const option = lookupPopup
            .getByRole("option")
            .filter({ hasText: userToSelect.username });
          await option.click();
          if (isArray) await expect(option.locator("input")).toBeChecked();
        }
        if (isArray) await page.keyboard.press("Escape");
        await expect(lookupButton).toContainText(selectedUser.username);
        await lookupExample.locator("summary").click();
        const currentValue = JSON.parse(
          await lookupExample.getByLabel("Current value").innerText(),
        ) as unknown;
        if (label.startsWith("ValueLookup")) {
          expect(currentValue).toEqual(
            isArray ?
              [stateUser.id, ...selectedUsers.map(({ id }) => id)]
            : selectedUser.id,
          );
        } else {
          expect(currentValue).toEqual(
            isArray ?
              [stateUser, ...selectedUsers].map(({ id }) => ({ id }))
            : { id: selectedUser.id },
          );
        }
        await lookupButton.click();
        for (const selected of selectedUsers) {
          const selectedOption = lookupPopup
            .getByRole("option")
            .filter({ hasText: selected.username });
          await expect(selectedOption).toBeVisible();
          if (isArray)
            await expect(selectedOption.locator("input")).toBeChecked();
        }
        await page.keyboard.press("Escape");
      }

      /* Filtering still applies when the unfiltered source needs remote search. */
      await expect(valueLookup.locator("button.select-button")).toHaveText(
        stateUser.username,
      );
    });
  } finally {
    await deployment.dispose();
  }
});

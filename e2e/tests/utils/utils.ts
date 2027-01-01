import {
  type PageWIds,
  type LocatorWIds,
  fillSmartFormAndInsert,
  clickInsertRow,
  getTestId,
  MINUTE,
  getTimeout,
  openConnection,
  getDashboardUtils,
  openWorkspaceMenu,
} from "../../../server/src/testing/ui/utils";
export * from "../../../server/src/testing/ui/utils";
import { Locator, type Page as PG, expect } from "@playwright/test";
import * as path from "path";
import type { GeneratedFunctionSchema } from "../../../common/DBGeneratedSchema";
import { Command, getCommandElemSelector, getDataKey } from "./Testing";
import { goTo } from "./goTo";
import { IS_GITHUB_WORKER, TEST_DB_NAME, USERS } from "./constants";

export const runDbsSql = async (
  page: PageWIds,
  query: string,
  args?: any,
  opts?: any,
) => {
  return runDbSql(page, query, args, opts, "dbs");
};

export const runDbSql = async (
  page: PageWIds,
  query: string,
  args?: any,
  opts?: any,
  dbType: "db" | "dbs" = "db",
) => {
  /** Wait for handle to become available */
  await page.waitForFunction(
    ({ dbType }) => {
      return (window as any)[dbType] !== undefined;
    },
    { dbType },
  );
  const [error, sqlResult] = (await page.evaluate(
    async ([query, args, opts, dbType]) => {
      try {
        const sql = (window as any)[dbType === "db" ? "sql" : "dbsSql"];
        if (!sql) throw dbType === "db" ? "db is missing" : "dbs is missing";
        const data = await sql(query, args, opts);
        return [undefined, data];
      } catch (error) {
        return [error];
      }
    },
    [query, args, opts, dbType],
  )) as any;
  if (error) {
    console.error(`Error running sql:`, error);
    throw error;
  }
  return sqlResult;
};

export const getMonacoEditorBySelector = async (
  page: PageWIds,
  parentSelector: string,
) => {
  const monacoEditor = await page
    .locator(`${parentSelector} .monaco-editor:visible`)
    .first();
  return monacoEditor;
};

export const getMonacoValue = async (
  page: PageWIds,
  parentSelector: string,
) => {
  await page.keyboard.press("Control+A");
  await page.waitForTimeout(1500);
  const monacoNode = await getMonacoEditorBySelector(page, parentSelector);
  const text = await monacoNode.evaluate((node) => {
    //@ts-ignore
    return node.parentElement!._getValue() as string;
  });
  // const text = await page.evaluate(
  //   () => window.getSelection()?.toString() ?? "",
  // );
  const normalizedText = text.replace(/\u00A0/g, " "); // Replace char 160 with char 32
  return normalizedText;
};

type KeyPress = "Control" | "Shift";
type InputKey =
  KeyPress | "Enter" | "Escape" | "Tab" | "Backspace" | "Delete" | "Space";
type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";
type ArrowKeyCombinations = `${KeyPress}+${ArrowKey | InputKey}`;
export type KeyPressOrCombination = InputKey | ArrowKeyCombinations | ArrowKey;

/**
 * Will overwrite all previous content
 */
export const monacoType = async (
  page: PageWIds,
  parentSelector: string,
  text: string,
  {
    deleteAll,
    deleteAllAndFill,
    pressBeforeTyping,
    pressAfterTyping,
    keyPressDelay = 100,
  }: {
    deleteAll?: boolean;
    deleteAllAndFill?: boolean;
    pressBeforeTyping?: KeyPressOrCombination[];
    pressAfterTyping?: KeyPressOrCombination[];
    keyPressDelay?: number;
  } = { deleteAll: true },
) => {
  const monacoEditor = await getMonacoEditorBySelector(page, parentSelector);
  await monacoEditor.click();
  await page.waitForTimeout(500);

  if (deleteAll || deleteAllAndFill) {
    await page.keyboard.press("Control+A");
    await page.waitForTimeout(500);
    await page.keyboard.press("Delete");
  }
  await page.waitForTimeout(500);
  await monacoEditor.click();
  await monacoEditor.blur();
  await page.waitForTimeout(500);
  await monacoEditor.click();
  await page.waitForTimeout(500);

  for (const key of pressBeforeTyping ?? []) {
    await page.keyboard.press(key);
    await page.waitForTimeout(50);
  }
  if (!keyPressDelay) {
    await monacoEditor.evaluate((node, text) => {
      //@ts-ignore
      console.log(node.parentElement!.editorRef);
      //@ts-ignore
      node.parentElement.editorRef.setValue(text);
    }, text);
    // await monacoEditor.fill(text, { force: true });
  } else if (deleteAllAndFill) {
    await page.keyboard.insertText(text);
  } else {
    await page.keyboard.type(text, { delay: keyPressDelay });
  }
  for (const key of pressAfterTyping ?? []) {
    await page.keyboard.press(key);
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(500);
};

export const runSql = async (page: PageWIds, query: string) => {
  await monacoType(page, `.ProstglesSQL`, query);
  await page.waitForTimeout(300);
  await page.getByTestId("W_SQLBottomBar.runQuery").click();
  await page.waitForTimeout(200);
  await page.getByTestId("W_SQLBottomBar.runQuery").isEnabled({ timeout: 5e3 });
  await page.waitForTimeout(1e3);
};

export const fillLoginFormAndSubmit = async (
  page: PageWIds,
  userNameAndPassword = "test_user",
) => {
  await page.locator("#username").waitFor({ state: "visible", timeout: 30e3 });
  await page.locator("#username").fill("");
  await page.locator("#username").fill(userNameAndPassword);
  const passwordInput = page.locator("#password");
  const submitButton = getLoginSubmitButton(page);
  if (!(await passwordInput.isVisible())) {
    await submitButton.click();
    await page
      .locator("#password:visible")
      .or(page.getByTestId("Login.error"))
      .first()
      .waitFor({ state: "visible" });
    if (!(await passwordInput.isVisible())) return;
  }
  await passwordInput.fill(userNameAndPassword);
  await submitButton.click();
};

export const getLoginSubmitButton = (page: PageWIds) =>
  page
    .getByRole("button", { name: "Continue", exact: true })
    .or(page.getByRole("button", { name: "Sign in", exact: true }));

export const login = async (
  page: PageWIds,
  userNameAndPassword = "test_user",
  url = "localhost:3004",
) => {
  await goTo(page, url);
  await fillLoginFormAndSubmit(page, userNameAndPassword);
  await page.locator("#username").waitFor({ state: "hidden", timeout: 30e3 });
};

export const typeConfirmationCode = async (page: PageWIds) => {
  await page.waitForTimeout(200);
  const code = await page.getByTitle("confirmation-code").textContent();
  await page.waitForTimeout(200);
  await page
    .locator(`input[name="confirmation"]`)
    .fill(code ?? "code not found on the page");
  await page.waitForTimeout(200);
};

export const forEachLocator = async (
  page: PageWIds,
  match: () => Promise<LocatorWIds> | LocatorWIds,
  onMatch: (locator: LocatorWIds) => Promise<void>,
) => {
  let items: LocatorWIds[] = [];
  do {
    items = await (await match()).all();
    const firstItem = items[0];
    if (firstItem) {
      await onMatch(firstItem);
      await page.waitForTimeout(220);
    }
  } while (items.length);
};

export const closeWorkspaceWindows = async (page: PageWIds) => {
  await forEachLocator(
    page,
    () => page.getByTestId("dashboard.window.close"),
    async (closeBtn) => {
      await closeBtn.click();
      /** SQL windows need save or delete confirmation */
      const deleteSqlBtn = await page.getByRole("button", {
        name: "Delete",
        exact: true,
      });
      if (await deleteSqlBtn.count()) {
        await deleteSqlBtn.click();
      }
      await page.waitForTimeout(220);
    },
  );

  const closeBtnsCount = await page
    .getByTestId("dashboard.window.close")
    .count();
  if (closeBtnsCount) {
    throw `${closeBtnsCount} windows are still opened`;
  }
  await page.waitForTimeout(100);
};
export const getSelector = ({
  testid,
  dataKey,
}: {
  testid: Command | undefined;
  dataKey: string | undefined;
}) =>
  [
    testid && `[data-command=${JSON.stringify(testid)}]`,
    dataKey && `[data-key=${JSON.stringify(dataKey)}]`,
  ]
    .filter(Boolean)
    .join("");

type FFilter = { fieldName: string; value: string }[];
type FData = Record<string, string>;
export const setTableRule = async (
  page: PageWIds,
  tableName: string,
  rule: {
    select?: { excludedFields?: string[]; forcedFilter?: FFilter };
    insert?: { excludedFields?: string[]; forcedData?: FData };
    update?: {
      excludedFields?: string[];
      forcedFilter?: FFilter;
      forcedData?: FData;
    };
    delete?: { forcedFilter?: FFilter };
  },
  isFileTable: boolean,
) => {
  const tableRow = await page.locator(getDataKey(tableName));

  const addSmartFilter = async ({
    fieldName,
    value,
  }: {
    fieldName: string;
    value: string;
  }) => {
    await page.getByTestId("SmartAddFilter").click();
    await page.locator(getDataKey(fieldName)).click();
    const filterWrapperSelector = `${getTestId("FilterWrapper")}${getDataKey(fieldName)}`;
    await page
      .locator(`${filterWrapperSelector} input[type="text"]`)
      .fill(value);
    await page.waitForTimeout(500);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
  };

  const setForcedFilter = async (forcedFilter?: FFilter) => {
    if (!forcedFilter) return;

    await page.getByTestId("ForcedFilterControl.type").click();
    await page.getByTestId("ForcedFilterControl.type.enabled").click();

    for (const { fieldName, value } of forcedFilter) {
      await addSmartFilter({ fieldName, value });
    }
  };

  const setExcludedFields = async (excludedFields?: string[]) => {
    if (!excludedFields?.length) return;

    await page.getByTestId("FieldFilterControl.type").click();
    await page.getByTestId("FieldFilterControl.type.except").click();
    await page.getByTestId("FieldFilterControl.select").click();
    await page.getByTestId("SearchList.toggleAll").click();
    for (const field of excludedFields) {
      await page.locator(`[data-key=${JSON.stringify(field)}]`).click();
      await page.waitForTimeout(500);
    }
    await page.keyboard.press("Escape");
  };

  const setForcedData = async (forcedData?: FData) => {
    if (!forcedData) return;

    // await page.getByTestId("ForcedDataControl.toggle").click();
    // for(const [fieldName, value] of Object.entries(forcedData)){
    //   await page.getByTestId("ForcedDataControl.addColumn").click();
    //   await page.locator(`[data-key=${JSON.stringify(fieldName)}]`).click();
    //   await page.locator(`input#${tableName}-${fieldName}`).type(value);
    //   await page.waitForTimeout(500);
    // }

    await page.getByTestId("CheckFilterControl.type").click();
    await page.getByTestId("CheckFilterControl.type.enabled").click();

    for (const [fieldName, value] of Object.entries(forcedData)) {
      await addSmartFilter({ fieldName, value });
    }
  };

  const toggleFileRule = async () => {
    const ruleToggle = await page.getByTestId("RuleToggle");
    if (isFileTable) {
      await ruleToggle.click();
      await page.getByTestId("TablePermissionControls.close").click();
    }
  };

  if (rule.select) {
    await tableRow.getByTestId("selectRule").click();
    await toggleFileRule();
    await page.waitForTimeout(500);

    if (!isEmpty(rule.select)) {
      await tableRow.getByTestId("selectRuleAdvanced").click();

      await setExcludedFields(rule.select.excludedFields);
      await setForcedFilter(rule.select.forcedFilter);

      await page.getByTestId("TablePermissionControls.close").click();
      await page.waitForTimeout(500);
    }
  }

  if (rule.insert) {
    await tableRow.getByTestId("insertRule").click();
    await toggleFileRule();
    await page.waitForTimeout(500);

    if (!isEmpty(rule.select)) {
      await tableRow.getByTestId("insertRuleAdvanced").click();

      await setExcludedFields(rule.insert.excludedFields);
      await setForcedData(rule.insert.forcedData);

      await page.getByTestId("TablePermissionControls.close").click();
      await page.waitForTimeout(500);
    }
  }

  if (rule.update) {
    await tableRow.getByTestId("updateRule").click();
    await toggleFileRule();
    await page.waitForTimeout(500);

    if (!isEmpty(rule.select)) {
      await tableRow.getByTestId("updateRuleAdvanced").click();

      await setExcludedFields(rule.update.excludedFields);
      await setForcedFilter(rule.update.forcedFilter);
      await setForcedData(rule.update.forcedData);

      await page.getByTestId("TablePermissionControls.close").click();
      await page.waitForTimeout(500);
    }
  }

  if (rule.delete) {
    await tableRow.getByTestId("deleteRule").click();
    await toggleFileRule();
    await page.waitForTimeout(500);

    if (!isEmpty(rule.select)) {
      await tableRow.getByTestId("deleteRuleAdvanced").click();

      await setForcedFilter(rule.delete.forcedFilter);

      await page.getByTestId("TablePermissionControls.close").click();
      await page.waitForTimeout(500);
    }
  }
  await page.waitForTimeout(500);
};

export const runDbsMethod = async <Name extends keyof GeneratedFunctionSchema>(
  page: PageWIds,
  methodName: Name,
  ...[args]: Parameters<GeneratedFunctionSchema[Name]>
): Promise<Awaited<ReturnType<GeneratedFunctionSchema[Name]>>> => {
  /** Wait for dbsMethod to become available */
  await page.waitForFunction(() => {
    return (window as any).dbsMethods !== undefined;
  });

  const result = await page.evaluate(
    async ({ methodName, args }) => {
      const dbsMethods = (window as any).dbsMethods;
      if (!dbsMethods) {
        throw "dbsMethods is missing";
      }
      const method = dbsMethods[methodName];
      if (!method) {
        throw `Method ${methodName} is missing in dbsMethods`;
      }
      const [data, err] = await method(args)
        .then((data: any) => [data, undefined])
        .catch((err: any) => {
          console.error(`Error running dbs method ${methodName}:`, err);
          return [undefined, err];
        });
      return [data, err];
    },
    { methodName, args },
  );
  const [data, err] = result as any;
  if (err) {
    throw err;
  }
  return data;
};

export const addExistingDatabase = async (page: PageWIds, dbName: string) => {
  await goTo(page, "localhost:3004/connections");
  await page.getByTestId("ConnectionServer.add").click();
  await page
    .locator(`[data-label="Select a database from this server"]`)
    .click();
  await page.getByTestId("ConnectionServer.add.existingDatabase").click();
  await page
    .getByTestId("ConnectionServer.add.existingDatabase")
    .locator(getDataKey(dbName))
    .click();
  await page.getByTestId("ConnectionServer.add.confirm").click();
};
export const createDatabase = async (
  dbName: string,
  page: PageWIds,
  fromTemplates = false,
  owner?: { name: string; pass: string },
) => {
  await goTo(page, "localhost:3004/connections");
  await page
    .locator(`[data-command="ConnectionServer.add"][data-key^="usr@localhost"]`)
    .first()
    .click();
  // await page.waitForTimeout(3000);
  if (fromTemplates) {
    await page.getByTestId("ConnectionServer.add.newDatabase").click();
    await page.getByTestId("ConnectionServer.SampleSchemas").click();
    await page
      .getByTestId("ConnectionServer.SampleSchemas")
      .locator(`[data-key=${JSON.stringify(dbName)}]`)
      .click();
  } else {
    await page.getByTestId("ConnectionServer.add.newDatabase").click();
    await page
      .getByTestId("ConnectionServer.NewDbName")
      .locator("input")
      .fill(dbName);
  }
  if (owner) {
    await page.getByTestId("ConnectionServer.withNewOwnerToggle").click();
    await page.waitForTimeout(500);
    await page
      .getByTestId("ConnectionServer.NewUserName")
      .locator("input")
      .fill(owner.name);
    await page
      .getByTestId("ConnectionServer.NewUserPassword")
      .locator("input")
      .fill(owner.pass);
    await page.waitForTimeout(500);
  }
  await page.getByTestId("ConnectionServer.add.confirm").click();
  /* Wait until db is created */
  const databaseCreationTime = (fromTemplates ? 4 : 1) * MINUTE;
  const workspaceCreationAndLoatTime = 3 * MINUTE;
  await page
    .getByTestId("ConnectionServer.add.confirm")
    .waitFor({ state: "detached", timeout: databaseCreationTime });
  await page
    .getByTestId("dashboard.menu")
    .waitFor({ state: "visible", timeout: workspaceCreationAndLoatTime });
};

export const dropConnectionAndDatabase = async (
  dbName: string,
  page: PageWIds,
  andDatabase = true,
) => {
  await page.waitForTimeout(2000);
  const connectionSelector = `[data-key=${JSON.stringify(dbName)}]`;
  await page.locator(connectionSelector).getByTestId("Connection.edit").click();

  await page.getByTestId("Connection.edit.delete").click();
  if (andDatabase) {
    await page.getByTestId("Connection.edit.delete.dropDatabase").click();
  }
  await typeConfirmationCode(page);
  await page.getByTestId("Connection.edit.delete.confirm").click();
  await page.waitForTimeout(5000);

  return { connectionSelector };
};

export const selectAndUpsertFile = async (
  page: PageWIds,
  onOpenFileDialog: (page: PageWIds) => Promise<void>,
  onBeforePressInsert?: () => Promise<void>,
  isUpdate = false,
) => {
  // Start waiting for file chooser before clicking. Note no await.
  const fileChooserPromise = page.waitForEvent("filechooser");
  await onOpenFileDialog(page);
  const fileChooser = await fileChooserPromise;
  const resolvedPath = path.resolve(path.join(__dirname, "../../" + fileName));

  await fileChooser.setFiles(resolvedPath);
  await onBeforePressInsert?.();
  await page
    .getByRole("button", { name: isUpdate ? "Update" : "Insert", exact: true })
    .click();
  if (isUpdate) {
    await page
      .getByRole("button", { name: "Update row!", exact: true })
      .click();
  }
};
export const TWENTY_SECONDS_OR_MORE = getTimeout(20_000);

export const fileName = "icon512.png";
export const uploadFile = async (page: PageWIds) => {
  await clickInsertRow(page, "files");
  await page.waitForTimeout(200);
  await selectAndUpsertFile(page, (page) =>
    page.getByTestId("FileBtn").click(),
  );
  const MINUTE = 60e3;
  await page
    .getByTestId("Popup.content")
    .waitFor({ state: "detached", ...getTimeout(2 * MINUTE) });
};

export const isEmpty = (obj?: any) => {
  return !obj || Object.keys(obj).length === 0;
};

export const getSearchListItem = (
  page: PageWIds | LocatorWIds,
  { dataKey }: { dataKey: string },
) => {
  return page.getByTestId("SearchList.List").locator(getDataKey(dataKey));
};

export const setWspColLayout = async (page: PageWIds) => {
  await page.getByTestId("dashboard.menu").waitFor({ state: "visible" });
  await getDashboardUtils(page).openMenuIfClosed();
  await page.getByTestId("dashboard.menu.settingsToggle").click();
  await page.getByTestId("dashboard.menu.settings.defaultLayoutType").click();
  await page
    .getByTestId("dashboard.menu.settings.defaultLayoutType")
    .locator(`[data-key="col"]`)
    .click();
  await page.getByTestId("Popup.close").last().click();
};
export const disablePwdlessAdminAndCreateUser = async (page: PageWIds) => {
  await page
    .getByRole("link", { name: "Users" })
    .waitFor({ state: "visible", timeout: 60e3 });
  await page.getByRole("link", { name: "Users" }).click();
  await expect(page).toHaveURL(/.*users/);
  // const currentUrl = page.url();
  // await page.goto();
  // await page.goto(`${currentUrl}users`, {
  //   waitUntil: "networkidle",
  //   timeout: 10e3,
  // });
  await page.getByRole("button", { name: "Create admin user" }).click();
  await page.locator("#username").fill(USERS.test_user);
  await page.locator("#new-password").fill(USERS.test_user);
  await page.locator("#confirm_password").fill(USERS.test_user);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForTimeout(5e3);
};

export const createAccessRule = async (
  page: PageWIds,
  userType: "default" | "public",
) => {
  /** Set permissions */
  await page.getByTestId("config.ac").click();
  await page.waitForTimeout(1e3);
  await page.getByTestId("config.ac.create").click();

  /** Setting user type to default */
  await page.getByTestId("config.ac.edit.user").click();
  await page.getByRole("option").getByText(userType).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();

  /** Setting AC Type to custom */
  await page
    .getByTestId("config.ac.edit.type")
    .locator(`button[value="Custom"]`)
    .click();
};
export const createAccessRuleForTestDB = async (
  page: PageWIds,
  userType: "default" | "public",
) => {
  await login(page);
  await page.getByRole("link", { name: "Connections" }).click();
  await page.getByRole("link", { name: TEST_DB_NAME }).click();
  await page
    .getByTestId("dashboard.goToConnConfig")
    .waitFor({ state: "visible", timeout: 10e3 });
  await page.getByTestId("dashboard.goToConnConfig").click();

  await createAccessRule(page, userType);
};

export const enableAskLLM = async (
  page: PageWIds,
  budgetUsd: number | null,
  providerApiUrl: string | undefined,
) => {
  await page.getByTestId("AskLLMAccessControl").click();
  if (providerApiUrl) {
    await page.getByTestId("SetupLLMCredentials.api").click();
    // await page.getByTestId("AddLLMCredentialForm").click();
    await page.getByTestId("dashboard.window.rowInsertTop").click();
    // await page.getByTestId("AddLLMCredentialForm.Provider").click();

    // await page
    //   .getByTestId("AddLLMCredentialForm.Provider")
    //   .locator(`[data-key="Custom"]`)
    //   .click();
    await runDbsSql(page, "DELETE FROM llm_providers WHERE id = 'Custom' ");
    await fillSmartFormAndInsert(page, "llm_credentials", {
      name: "my credential",
      api_key: "nothing",
      provider_id: {
        id: "Custom",
        api_url: providerApiUrl,
        logo_url: "/icons/CloudQuestionOutline.svg",
        llm_models: [
          {
            name: "mymodel",
          },
        ],
      },
    });
    // await page.getByTestId("AddLLMCredentialForm.Save").click();
  }
  await page.getByTestId("AskLLMAccessControl.AllowAll").click();
  await page.waitForTimeout(1e3);
  if (budgetUsd !== null) {
    await page
      .getByTestId("AskLLMAccessControl.budgetUsd")
      .locator("input")
      .fill(budgetUsd.toString());
  }
  await page.getByTestId("Popup.close").click();
};
export const getAskLLMLastMessage = async (page: PageWIds) => {
  const lastIncomingMessage = page
    .getByTestId("AskLLM.popup")
    .locator(".message.incoming")
    .last();

  /** Await any in progress tool calls */
  const toolCallBtns = await lastIncomingMessage
    .getByTestId("ToolUseMessage.toggle")
    .all();

  await Promise.all(
    [...toolCallBtns, lastIncomingMessage].map((btn) =>
      btn
        .getByTestId("Loading")
        .waitFor({ state: "detached", timeout: 30_000 }),
    ),
  );
  await page.waitForTimeout(1500);
  return lastIncomingMessage;
};

const waitForAllMatchingLocatorsToDisappear = async (
  locator: LocatorWIds,
  timeout = 100_000,
) => {
  const start = Date.now();
  let tries = 0;
  for (;;) {
    const count = await locator.count();
    if (!count) {
      if (tries > 2) {
        return;
      } else {
        tries++;
      }
    } else {
      tries = 0;
      if (Date.now() - start > timeout) {
        throw new Error(
          `Timeout reached (${timeout}ms) waiting for locators to disappear. Still ${count} remaining.`,
        );
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

export const sendAskLLMMessage = async (
  page: PageWIds,
  msg: string,
  waitForLoadingToStop:
    | boolean
    | {
        onAfterSend: () => Promise<void>;
      } = true,
) => {
  const textArea = page
    .getByTestId("AskLLM.popup")
    .getByTestId("Chat.textarea");
  await expect(textArea).toBeEnabled(TWENTY_SECONDS_OR_MORE);
  await textArea.fill(msg);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  if (waitForLoadingToStop) {
    if (typeof waitForLoadingToStop === "object") {
      await waitForLoadingToStop.onAfterSend();
    }
    await waitForAllMatchingLocatorsToDisappear(
      page.getByTestId("Chat.messageList").getByTestId("Loading"),
    );
  }
};
export const getLLMResponses = async (
  page: PageWIds,
  questions: string[],
  openWindow = true,
) => {
  if (openWindow) {
    await page.getByTestId("AskLLM").click();
  }
  await page.getByTestId("AskLLM.popup").waitFor({ state: "visible" });
  await page.waitForTimeout(2e3);
  const result: {
    response: string | null;
    isOk: boolean;
  }[] = [];

  for (const question of questions) {
    await sendAskLLMMessage(page, question);
    const responseMessage = await getAskLLMLastMessage(page);
    const response = await responseMessage.textContent();
    result.push({
      response,
      isOk: !!response?.includes("Mocked response"),
    });
    await page.waitForTimeout(3000);
  }
  if (openWindow) {
    await page.getByTestId("Popup.close").click();
  }
  return result;
};

export const toggleMCPTools = async (
  page: PageWIds,
  toolNames: string[],
  toggleAutoApprove?: boolean,
) => {
  await page.getByTestId("LLMChatOptions.MCPTools").click({ timeout: 10e3 });
  await page.waitForTimeout(1000);
  for (const toolName of toolNames) {
    await page
      .getByTestId("LLMChatOptions.MCPTools")
      .getByTestId("MCPServerTools")
      .getByText(toolName, { exact: true })
      .click({ timeout: 30e3 });
    await page.waitForTimeout(1500);
  }
  if (toggleAutoApprove) {
    const node = page.getByTestId("MCPServers.toggleAutoApprove");
    await node.waitFor({ state: "visible", timeout: 10e3 });
    if ((await node.textContent())?.includes(": ON")) {
      await node.click();
    }
    await page.waitForTimeout(1000);
    await node.click();
  }
  await page.getByTestId("Popup.close").last().click();
  await page.waitForTimeout(500);
};

export const loginWhenSignupIsEnabled = async (
  page: PageWIds,
  userNameAndPassword = "test_user",
) => {
  await goTo(page, "/auth/login");
  await page.locator("#username").fill(userNameAndPassword);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("#password").waitFor({ state: "visible" });
  await page.locator("#password").fill(userNameAndPassword);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByTestId("App.colorScheme").waitFor({ state: "visible" });
  await page.waitForTimeout(500);
};

const backupNames = "Demo";
export const restoreFromBackup = async (
  page: PageWIds,
  backupFileName?: typeof backupNames,
) => {
  const backupListItems = await page
    .getByTestId("BackupsControls.Completed")
    .locator(".SmartCard");
  await backupListItems.first().waitFor({ state: "visible" });
  const backupItem =
    backupFileName ?
      backupListItems.filter({ hasText: `Backup name${backupFileName}` })
    : backupListItems;
  await backupItem
    .getByRole("button", { name: "Restore...", exact: true })
    .click();
  await typeConfirmationCode(page);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
};

export const setPromptByText = async (
  page: PageWIds,
  text: string,
  closePopup = true,
) => {
  await page.getByTestId("LLMChatOptions.Prompt").click();
  const promptBtn = page
    .locator(".SmartCard button", { hasText: text })
    .first();
  if ((await promptBtn.getAttribute("data-color")) !== "action") {
    await promptBtn.click();
    await expect(promptBtn).not.toBeDisabled(TWENTY_SECONDS_OR_MORE);
  }
  await page.waitForTimeout(3e3); // wait for prompt tools to be set
  if (!closePopup) return;
  await page
    .getByTestId("LLMChatOptions.Prompt")
    .getByTestId("Popup.close")
    .click();
};

export const setModelByText = async (page: PageWIds, text: string) => {
  await page.getByTestId("LLMChatOptions.Model").click();
  await page.waitForTimeout(500);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1e3); // wait for model to be set
};

export const setupProstglesLLMProvider = async (page: PageWIds) => {
  const aiDemoDBName = "prostgles_video_demo" as const;
  await openConnection(page, "cloud");
  await openConnection(page, aiDemoDBName);
  await runDbsSql(page, "TRUNCATE llm_chats CASCADE");
  await runDbsSql(
    page,
    `
      DELETE FROM llm_credentials WHERE provider_id = 'Prostgles';
      UPDATE llm_providers 
      SET api_url = 'http://localhost:3005/rest-api/methods/askLLM'
      WHERE id = 'Prostgles';
      /*
        UPDATE published_methods
        SET connection_id = (
          SELECT id FROM connections WHERE "name" = '${aiDemoDBName}'
        )
        WHERE name = 'askLLM';
      */
     `,
  );
  const activeSession = await runDbsSql(
    page,
    `SELECT *
        FROM sessions
        WHERE user_id = (SELECT id FROM users WHERE username = 'test_user')
        AND active = true
        ORDER BY id_num DESC
        LIMIT 1`,
    {},
    { returnType: "rows" },
  );
  if (!activeSession.length) {
    throw new Error("No active session found for test_user");
  }
  await runDbsSql(
    page,
    `INSERT INTO llm_credentials(provider_id, api_key, user_id)
      VALUES('Prostgles', \${api_key} , \${user_id} )
      `,
    { api_key: btoa(activeSession[0].id), user_id: activeSession[0].user_id },
  );
};

/** Delete existing chat during local testing */
export const deleteExistingLLMChat = async (page: PageWIds) => {
  const optsToggle = page.getByTestId("LLMChatOptions.toggle");
  if ((await optsToggle.count()) === 0) {
    await page.getByTestId("AskLLM").click();
  }
  await page.getByTestId("LLMChatOptions.toggle").click();
  await page.getByTestId("SmartForm.delete").click();
  await page.getByTestId("SmartForm.delete.confirm").click();
  await page.waitForTimeout(1e3);
};

export const deleteAllWorkspaces = async (page: PageWIds): Promise<void> => {
  let menu = await openWorkspaceMenu(page);
  /* Do not delete the replacement created after removing the last workspace. */
  const workspaceNames = await menu
    .getByTestId("WorkspaceMenu.SearchList")
    .getByRole("option")
    .evaluateAll((rows) =>
      rows
        .map((row) => row.getAttribute("data-key")!)
        .filter((name) => name !== "default"),
    );
  for (const workspaceName of workspaceNames) {
    menu = await openWorkspaceMenu(page);
    const workspace = menu
      .getByTestId("WorkspaceMenu.SearchList")
      .locator(getDataKey(workspaceName));
    await workspace.hover();
    await workspace.getByTitle("Workspace actions").click();
    await page.getByTestId("WorkspaceDeleteBtn").click();
    await Promise.all([
      page.waitForEvent("load"),
      page.getByTestId("WorkspaceDeleteBtn.Confirm").click(),
    ]);
  }
  await page.getByTestId("dashboard.menu").waitFor({
    state: "visible",
    timeout: 10e3,
  });
  const workspacePopup = page.getByRole("dialog").filter({
    has: page.getByTestId("WorkspaceMenu.list"),
  });
  if (await workspacePopup.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(workspacePopup).toBeHidden();
  }
};

export const newChat = async (page: PageWIds) => {
  const chatSelector = page.getByTestId("LLMChat.select");
  const previousChatId = await chatSelector.getAttribute("data-key");
  await page.getByTestId("AskLLMChat.NewChat").click();
  await expect
    .poll(async () => {
      const activeChatId = await chatSelector.getAttribute("data-key");
      return !!activeChatId && activeChatId !== previousChatId;
    }, TWENTY_SECONDS_OR_MORE)
    .toBe(true);
  await expect(page.getByTestId("Chat.textarea")).toBeEnabled(
    TWENTY_SECONDS_OR_MORE,
  );
};

export const setupMagicLinkAuth = async (page: PageWIds, smtpPort: number) => {
  await page.getByTestId("AuthProviderSetup.signupMode").click();
  await page.locator('[data-key="public"]').click();
  await page.getByTestId("EmailAuthSetup").locator("button").click();
  await page.getByTestId("EmailAuthSetup.SignupType").click();
  await page.locator(`[data-key="withMagicLink"]`).click();
  await page.getByTestId("EmailSMTPAndTemplateSetup").locator("button").click();
  await page.getByTestId("EmailSMTPSetup").locator("button").click();
  await page.locator("input#smtp-Port").fill(smtpPort.toString());
  await page.locator("input#smtp-Host").fill("127.0.0.1");
  const saveSMTP = page.getByTestId("EmailSMTPAndTemplateSetup.save");
  if (await saveSMTP.isEnabled()) {
    await saveSMTP.click();
  } else {
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    const saveAuth = page
      .getByTestId("EmailAuthSetup")
      .getByRole("button", { name: "Save", exact: true });
    if (await saveAuth.isVisible()) await saveAuth.click();
  }
  await page.waitForTimeout(1500);
  const errNodeCount = await page.getByTestId("EmailAuthSetup.error").count();
  await expect(errNodeCount).toBe(0);
};

export const clickAndWait = async (
  btnLocator: LocatorWIds,
  timeout = IS_GITHUB_WORKER ? 220_000 : 120_000,
) => {
  await btnLocator.click();
  await btnLocator.page().waitForTimeout(200);
  await expect(btnLocator).toBeDisabled();
  await expect(btnLocator).toBeEnabled({ timeout }); // waits until loading finishes
};

export const enableMCPServers = async (
  page: PageWIds,
  serverNames: string[],
  needsConfigSetup = false,
  toggleOn = true,
) => {
  await page.getByTestId("LLMChatOptions.MCPTools").click({ timeout: 10e3 });
  for (const serverName of serverNames) {
    const toggleCheckbox = page
      .locator(getDataKey(serverName))
      .getByTestId("MCPServerFooterActions.enableToggle");

    await toggleCheckbox.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await toggleCheckbox.click();
    await page.waitForTimeout(500);
    if (!needsConfigSetup) {
      if (toggleOn) {
        await expect(toggleCheckbox).toBeChecked({ timeout: 15e3 });
      } else {
        await expect(toggleCheckbox).not.toBeChecked({ timeout: 15e3 });
      }
    }
  }
};

export const deletePreviousMessages = async (page: PageWIds) => {
  const firstMessage = await page.getByTestId("AskLLM.DeleteMessage").first();
  if (await firstMessage.count()) {
    await firstMessage.click();
    await page.locator(getDataKey("allToBottom")).click();
  }
};

export const allowOnce = async (page: PageWIds, doClick = true) => {
  const allowOnceBtn = await page
    .getByTestId("AskLLMToolApprover.AllowOnce")
    .last();
  await allowOnceBtn.waitFor({ state: "visible", timeout: 15000 });
  doClick && (await allowOnceBtn.click());
  await page.waitForTimeout(2500);
};

// This function is used to scroll an element into view, playwright's version of this scrollIntoViewIfNeeded() results in flaky tests
export async function scrollElementIntoView(locator: Locator): Promise<void> {
  await locator.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
}

export const addFileToChat = async (page: PageWIds, filePath: string) => {
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("Chat.addFiles").click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(filePath);
};

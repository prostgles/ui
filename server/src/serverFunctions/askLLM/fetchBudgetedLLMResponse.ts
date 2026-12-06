import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import type { AskLLMArgs } from "./askLLM";
import {
  fetchLLMResponse,
  type FetchLLMResponseArgs,
} from "./fetchLLMResponse";
import type { ValidatedAskLLMChatOptions } from "./getValidatedAskLLMChatOptions";

export const fetchBudgetedLLMResponse = async ({
  dbs,
  user,
  budgets,
  responseMessageId,
  ...request
}: FetchLLMResponseArgs &
  Pick<AskLLMArgs, "dbs" | "user"> &
  Pick<ValidatedAskLLMChatOptions, "budgets"> & {
    responseMessageId: DBSSchema["llm_messages"]["id"];
  }) => {
  let publicIp: string | null = null;
  if (user.type === USER_TYPES.PUBLIC) {
    const session = await dbs.sessions.findOne(
      { user_id: user.id },
      { select: { ip_address: 1 } },
    );
    if (!session?.ip_address) {
      throw new Error("Public session IP not found");
    }
    publicIp = session.ip_address;
  }

  return dbs.tx(async (tx, sql) => {
    /* Keep the user until the charge commits and serialize calls sharing a budget. */
    const budgetLock =
      budgets.length ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared";
    const budgetKey = publicIp ?? user.id;
    await sql.one(
      `SELECT ${budgetLock}(hashtextextended($1, 0)) 
      FROM users 
      WHERE id = $2 FOR KEY SHARE`,
      [`llm:${budgetKey}`, user.id],
    );
    const budgetFilter =
      publicIp ? "public_ip = $2" : "user_id = $2 AND public_ip IS NULL";
    for (const budget of budgets) {
      const { exhausted, missing_cost } = await sql.one<{
        exhausted: boolean;
        missing_cost: boolean;
      }>(
        `SELECT COALESCE(SUM(cost_usd), 0) >= $1 AS exhausted,
          COUNT(*) FILTER (WHERE cost_usd IS NULL) > 0 AS missing_cost
         FROM llm_usage 
         WHERE ${budgetFilter} AND charged_at > statement_timestamp() - $3::interval`,
        [budget.amount_usd, budgetKey, budget.interval],
      );
      if (missing_cost)
        throw new LLMBudgetError(
          "A previous model call has no reported cost in this budget interval",
        );
      if (exhausted)
        throw new LLMBudgetError(
          `LLM budget reached ($${budget.amount_usd} per ${budget.interval})`,
        );
    }
    const response = await fetchLLMResponse(request);
    await tx.llm_usage.insert({
      message_id: responseMessageId,
      user_id: user.id,
      public_ip: publicIp,
      cost_usd: response.cost ?? null,
    });
    return response;
  });
};

export class LLMBudgetError extends Error {}

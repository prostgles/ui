import { getChatCredentialAccess } from "./getChatCredentialAccess";
import { credentialOrderBy } from "./fetchModels";
import { getBestLLMChatModel, type AskLLMArgs } from "./askLLM";

export type ValidatedAskLLMChatOptions = Awaited<
  ReturnType<typeof getValidatedAskLLMChatOptions>
>;
export const getValidatedAskLLMChatOptions = async ({
  userMessage,
  type,
  chatId,
  connectionId,
  dbs,
  user,
}: AskLLMArgs) => {
  if (!userMessage.length && type === "new-message") {
    throw "Message is empty";
  }
  if (!Number.isInteger(chatId)) {
    throw "chatId must be an integer";
  }
  const getChat = () => dbs.llm_chats.findOne({ id: chatId, user_id: user.id });
  const maybeChat = await getChat();
  if (
    !maybeChat ||
    (maybeChat.connection_id && maybeChat.connection_id !== connectionId)
  ) {
    throw new Error("Chat not found on this connection");
  }
  const { llm_prompt_id } = maybeChat;
  const { credentialFilter, budgets } = await getChatCredentialAccess(
    dbs,
    user.type,
    maybeChat,
  );
  let model = maybeChat.model;
  if (!model) {
    model = (await getBestLLMChatModel(dbs, credentialFilter)).id;
    await dbs.llm_chats.update({ id: chatId }, { model });
  }
  const chat = { ...maybeChat, model };
  const llm_credential = await dbs.llm_credentials.findOne(
    {
      ...credentialFilter,
      $existsJoined: {
        path: ["llm_providers", "llm_models"],
        filter: { id: model },
      },
    },
    { orderBy: credentialOrderBy },
  );
  if (!llm_credential)
    throw new Error("No permitted LLM credential for this model");
  const { agent_info } = chat;
  let prompt =
    agent_info?.type !== "orchestrator" ? (agent_info?.prompt ?? "") : "";
  if (llm_prompt_id && agent_info?.type !== "agent") {
    const promptObj = await dbs.llm_prompts.findOne({ id: llm_prompt_id });
    if (!promptObj) throw "Prompt not found";
    ({ prompt } = promptObj);
  }

  return {
    prompt,
    chat,
    llm_credential,
    budgets,
    getChat,
  };
};

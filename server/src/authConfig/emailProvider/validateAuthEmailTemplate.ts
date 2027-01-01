import {
  getMagicLinkEmailFromTemplate,
  getVerificationEmailFromTemplate,
} from "@common/OAuthUtils";
import type { DatabaseConfigs } from "../..";

type AuthEmailConfig = NonNullable<DatabaseConfigs["auth_providers"]>["email"];

export const validateAuthEmailTemplate = (email: AuthEmailConfig) => {
  if (!email) return;

  const { emailLoginType, emailTemplate } = email;
  const sample = {
    template: emailTemplate,
    url: "https://example.com",
    code: "123456",
  };
  const render =
    emailLoginType === "withMagicLink" ?
      getMagicLinkEmailFromTemplate
    : getVerificationEmailFromTemplate;
  try {
    render(sample);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Invalid auth_providers.email.emailTemplate (${emailLoginType}): ${message}`,
      { cause: error },
    );
  }
};

import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import { verifySMTPConfig } from "@src/Emails/sendEmail";
import { getSMTPWithTLS } from "@src/authConfig/emailProvider/getEmailClient";
import { validateAuthEmailTemplate } from "@src/authConfig/emailProvider/validateAuthEmailTemplate";
import type { TableHooks } from "prostgles-server";

export const databaseConfigsTableHooks = {
  database_configs: {
    afterEach: [
      {
        commands: { insert: 1, update: 1 },
        changedFields: ["auth_providers"],
        validate: async ({ row }) => {
          const email = row.auth_providers?.email;
          validateAuthEmailTemplate(email);
          if (email?.enabled) {
            await verifySMTPConfig(getSMTPWithTLS(email.smtp));
          }
        },
      },
    ],
  },
} satisfies TableHooks<DBGeneratedSchema>;

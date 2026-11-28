import { isObject } from "@common/publishUtils";
import { getProperty, PROSTGLES_ASK_LLM_PATH } from "@common/utils";
import { SuccessMessage } from "@components/Animations";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol } from "@components/Flex";
import FormField from "@components/FormField/FormField";
import { ERR_CODE_MESSAGES } from "prostgles-client";
import React, { useState } from "react";
import { usePrglCore } from "src/useAppState/PrglCoreContextProvider";
import type { SetupLLMCredentialsProps } from "./SetupLLMCredentials";

export const ProstglesSignup = ({
  setupState,
}: Pick<SetupLLMCredentialsProps, "setupState">) => {
  const { dbsMethods, dbs } = usePrglCore();
  const [email, setEmail] = React.useState(
    setupState.globalSettings?.data?.prostgles_registration?.email || "",
  );
  const [didSendCode, setDidSendCode] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [error, setError] = useState<unknown>();
  return (
    <FlexCol className="ProstglesSignup">
      <div>
        Provide an email address to get started.
        <br />
        Registering will get you free credits for OpenAI and Anthropic.
      </div>
      <FormField
        id="email"
        type="email"
        label="Email"
        value={email}
        required={true}
        onChange={(email) => {
          setEmail(email);
        }}
      />
      {didSendCode && (
        <>
          <SuccessMessage
            variant="text-sized"
            message="A code was sent to your email. Enter the code to complete registration"
            style={{ flex: 1, minWidth: 0 }}
          />
          <FormField
            id="otp-code"
            type="text"
            label="OTP Code"
            value={otpCode}
            required={true}
            onChange={(otpCode) => {
              setOtpCode(otpCode);
            }}
          />
        </>
      )}
      <ErrorComponent error={error} />
      <Btn
        variant="filled"
        color="action"
        className="mt-1"
        size="default"
        data-command="ProstglesSignup.continue"
        onClickPromise={async () => {
          setError(undefined);
          try {
            const { token, host, error, hasError } =
              await dbsMethods.prostglesSignup!({ email, code: otpCode });
            if (hasError) {
              throw error;
            }
            setDidSendCode(true);
            if (!token) return;
            const api_key = btoa(token);
            await dbs.llm_providers.update(
              {
                id: "Prostgles",
              },
              {
                api_url: `${host}${PROSTGLES_ASK_LLM_PATH}`,
              },
            );
            await dbs.llm_credentials.insert({
              provider_id: "Prostgles",
              api_key,
              user_id: undefined as unknown as string,
            });
            /** This will trigger a page reload. Keep it last to ensure any errors during token validation are shown */
            await dbs.global_settings.update(
              {},
              { prostgles_registration: { email, token, enabled: true } },
            );
          } catch (err) {
            if (isObject(err) && "code" in err) {
              setError(getProperty(ERR_CODE_MESSAGES, err.code) ?? err);
            } else {
              setError(err);
            }
          }
        }}
      >
        Continue
      </Btn>
    </FlexCol>
  );
};

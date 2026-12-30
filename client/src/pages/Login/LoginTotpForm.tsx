import React from "react";
import FormField from "@components/FormField/FormField";
import Btn from "@components/Btn";
import type { useAuthState } from "prostgles-client";

export const LoginTotpFormFields = ({
  formHandlers,
  setState,
}: ReturnType<typeof useAuthState>) => {
  if (
    !formHandlers ||
    (formHandlers.state !== "loginTotp" &&
      formHandlers.state !== "loginTotpRecovery")
  ) {
    return null;
  }

  return formHandlers.state === "loginTotp" ?
      <>
        <p>Open your authentication app and enter the code for Prostgles UI</p>
        <FormField
          id="totp_token"
          size="default"
          value={formHandlers.totpToken}
          inputProps={{
            id: "totp_token",
            inputMode: "numeric",
            maxLength: 6,
            autoComplete: "one-time-code",
          }}
          type="text"
          label="6-digit code"
          onChange={formHandlers.setTotpToken}
        />
        <div className="flex-row ai-center mt-p25">
          <div className="text-1p5">Or</div>
          <Btn
            type="button"
            color="action"
            size="small"
            onClick={() => {
              formHandlers.setTotpToken("");
              setState("loginTotpRecovery");
            }}
          >
            Enter recovery code
          </Btn>
        </div>
      </>
    : <>
        <p>Enter the recovery code you saved when you set up 2FA.</p>
        <FormField
          id="totp_recovery_code"
          size="default"
          inputProps={{
            id: "totp_recovery_code",
          }}
          value={formHandlers.totpRecoveryCode}
          type="text"
          label="2FA Recovery code"
          onChange={(v) => formHandlers.setTotpRecoveryCode(v)}
        />
        <Btn
          type="button"
          color="action"
          size="small"
          onClick={() => {
            formHandlers.setTotpRecoveryCode("");
            setState("loginTotp");
          }}
        >
          Cancel
        </Btn>
      </>;
};

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TextField } from "@/components/ui/fields";
import { ActionForm, SubmitButton } from "@/components/ui/interactive";
import { setupAvailable } from "@/server/auth/accounts";
import { createOwner } from "./actions";

export const metadata: Metadata = { title: "First-time setup" };
export const dynamic = "force-dynamic";

/** Creates the first Owner account. Closes permanently once any employee exists. */
export default async function SetupPage() {
  if (!(await setupAvailable())) redirect("/login");
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6 py-12">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold text-ink">Create the Owner account</h1>
        <p className="mt-1 text-sm text-ink-3">This page works once. The Owner can then add everyone else under Team &amp; roles.</p>
        <ActionForm action={createOwner} className="mt-6 space-y-4">
          <TextField label="Setup code" name="code" type="password" autoComplete="off" required hint="The SETUP_CODE value from the hosting settings" />
          <TextField label="Full name" name="full_name" autoComplete="name" required />
          <TextField label="Email" name="email" type="email" autoComplete="username" required />
          <TextField label="Password" name="password" type="password" autoComplete="new-password" required hint="At least 10 characters with upper and lower case letters and a number" />
          <TextField label="Confirm password" name="confirm" type="password" autoComplete="new-password" required />
          <SubmitButton className="w-full" pendingText="Creating…">Create account</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}

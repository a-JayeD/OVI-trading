import { StatusPage } from "@/components/system/status-page";
import { signOutAction } from "@/app/(app)/shell-actions";

export default function NoAccess() {
  return (
    <StatusPage code="—" title="Your account is not active">
      <p>You are signed in, but there is no active employee record linked to your account, or it has been suspended.
        Please contact your administrator.</p>
      <form action={signOutAction} className="mt-6">
        <button className="text-sm font-semibold text-gold-ink hover:underline">Sign out</button>
      </form>
    </StatusPage>
  );
}

import { LinkButton } from "@/components/ui/primitives";
import { StatusPage } from "@/components/system/status-page";

export default function Forbidden() {
  return (
    <StatusPage code="403" title="You don't have access to this area" action={<LinkButton href="/dashboard" variant="primary">Back to dashboard</LinkButton>}>
      Your role does not include the permission needed for this page. If you need access, ask an Owner or administrator
      to update your role.
    </StatusPage>
  );
}

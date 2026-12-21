import { LinkButton } from "@/components/ui/primitives";
import { StatusPage } from "@/components/system/status-page";

export default function NotFound() {
  return (
    <StatusPage code="404" title="Record not found" action={<LinkButton href="/dashboard" variant="primary">Back to dashboard</LinkButton>}>
      The page or record does not exist, or you do not have permission to view it.
    </StatusPage>
  );
}

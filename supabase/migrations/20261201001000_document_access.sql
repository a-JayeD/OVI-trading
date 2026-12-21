-- =============================================================================
-- OVI DRIVE — Migration 1000: Document access logging
-- -----------------------------------------------------------------------------
-- Every document download is recorded (document_access_log + audit event).
-- The function re-checks visibility with the same rules as the RLS policy, so
-- it cannot be used to probe documents the caller may not see.
-- =============================================================================

create or replace function app.log_document_access(p_document uuid, p_action text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_doc public.documents;
begin
  if p_action not in ('view', 'download') then
    perform app.fail('Unknown document action');
  end if;
  select * into v_doc from public.documents where id = p_document;
  if not found
     or not (app.has_perm('documents.view') or v_doc.uploaded_by = app.me())
     or (v_doc.is_confidential and not app.has_perm('documents.confidential'))
     or (v_doc.removed_at is not null and not app.has_perm('documents.manage')) then
    return false;
  end if;
  insert into public.document_access_log (document_id, employee_id, action) values (p_document, app.me(), p_action);
  perform audit.log_event('document', 'document.' || p_action, 'documents', p_document::text,
    jsonb_build_object('title', v_doc.title, 'confidential', v_doc.is_confidential));
  return true;
end $$;

revoke all on function app.log_document_access(uuid, text) from public, anon;
grant execute on function app.log_document_access(uuid, text) to authenticated;

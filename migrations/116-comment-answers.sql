-- An answer stands twice: with the try that sent it, and as a comment of the Page's own. Both go when the comment does.
create or replace function forget_comments(home uuid,which uuid[]) returns void language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update ai_drafts set text='',question=null,help=coalesce(help,'commentGone') where workspace_id=home and comment_id=any(which);
  update comments c set text='',author_ref=null,author_name=null,gone_at=coalesce(gone_at,now()) where workspace_id=home
    and (id=any(which) or (own and exists (select 1 from comment_actions a where a.workspace_id=home and a.kind='reply'
      and a.comment_id=any(which) and a.external_id=c.external_id)));
  update comment_actions set text='',state=case when state in ('queued','sending') then 'failed' else state end,
    failure=case when state in ('queued','sending') then 'commentGone' else failure end,settled_at=coalesce(settled_at,now())
    where workspace_id=home and comment_id=any(which);
end $$;

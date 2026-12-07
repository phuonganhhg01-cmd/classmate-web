-- CLASSMATE: quy trình học sinh xin vào lớp và GVCN duyệt
-- BỔ SUNG, không xóa bảng hoặc dữ liệu hiện có.
begin;
create extension if not exists pgcrypto;

-- Trigger hồ sơ: lấy vai trò người dùng từ metadata khi đăng ký.
-- LƯU Ý: bản thử nghiệm cho phép người dùng tự chọn teacher/student.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, full_name, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name',''),'Người dùng mới'),
    case when new.raw_user_meta_data->>'account_type' = 'teacher' then 'teacher' else 'student' end
  )
  on conflict (id) do update
  set full_name = excluded.full_name;
  return new;
end;
$$;

create table if not exists public.cm_class_join_requests (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  class_member_id uuid not null references public.class_members(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz
);
create unique index if not exists cm_one_pending_join_per_user
on public.cm_class_join_requests(class_id,user_id) where status='pending';

create or replace function public.cm_is_teacher(p_class_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(
  select 1 from public.classes c
  left join public.schools s on s.id=c.school_id
  where c.id=p_class_id and (c.created_by=(select auth.uid()) or s.owner_id=(select auth.uid()))
 );
$$;

create or replace function public.cm_submit_member_join_request(p_join_code text,p_student_name text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_class uuid; v_member uuid; v_request uuid;
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and role='student') then
   raise exception 'Chỉ tài khoản học sinh mới được gửi yêu cầu tham gia';
 end if;
 select id into v_class from public.classes where upper(join_code)=upper(trim(p_join_code));
 if v_class is null then raise exception 'Mã lớp không hợp lệ'; end if;
 select id into v_member from public.class_members
 where class_id=v_class and lower(trim(student_name))=lower(trim(p_student_name))
   and user_id is null and coalesce(archived,false)=false
 limit 1 for update;
 if v_member is null then raise exception 'Không tìm thấy tên trong danh sách lớp hoặc học sinh đã được liên kết'; end if;
 if exists(select 1 from public.cm_class_join_requests where class_id=v_class and user_id=auth.uid() and status='pending') then
   raise exception 'Bạn đã gửi yêu cầu, hãy chờ giáo viên duyệt';
 end if;
 insert into public.cm_class_join_requests(class_id,class_member_id,user_id)
 values(v_class,v_member,auth.uid()) returning id into v_request;
 return v_request;
end;
$$;

create or replace function public.cm_review_member_join_request(p_request_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path=public
as $$
declare v_req public.cm_class_join_requests%rowtype;
begin
 select * into v_req from public.cm_class_join_requests where id=p_request_id for update;
 if v_req.id is null then raise exception 'Không tìm thấy yêu cầu'; end if;
 if not public.cm_is_teacher(v_req.class_id) then raise exception 'Bạn không có quyền duyệt lớp này'; end if;
 if v_req.status <> 'pending' then raise exception 'Yêu cầu đã được xử lý'; end if;
 if p_approve then
   update public.class_members set user_id=v_req.user_id where id=v_req.class_member_id and user_id is null;
   if not found then raise exception 'Học sinh đã được liên kết với tài khoản khác'; end if;
 end if;
 update public.cm_class_join_requests set status=case when p_approve then 'approved' else 'rejected' end,
   reviewed_by=auth.uid(), reviewed_at=now() where id=p_request_id;
end;
$$;

alter table public.cm_class_join_requests enable row level security;
drop policy if exists cm_class_join_requests_read on public.cm_class_join_requests;
create policy cm_class_join_requests_read on public.cm_class_join_requests
for select to authenticated
using (user_id=auth.uid() or public.cm_is_teacher(class_id));

grant select on public.cm_class_join_requests to authenticated;
grant execute on function public.cm_submit_member_join_request(text,text) to authenticated;
grant execute on function public.cm_review_member_join_request(uuid,boolean) to authenticated;
grant execute on function public.cm_is_teacher(uuid) to authenticated;
commit;

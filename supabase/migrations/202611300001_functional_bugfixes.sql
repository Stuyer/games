-- Migration 024: Functional bugfixes and schema consistency hardening.
-- Apply after 202611250001_edit_pending_submissions.sql.

-- 1. Restore SECURITY INVOKER on search_game_catalog (regression introduced in 202611060002).
alter function public.search_game_catalog(text, integer) security invoker;

-- 2. Align title length CHECK constraints on games and game_submissions with game_catalog (160 chars).
alter table public.games
  drop constraint if exists games_title_length;
alter table public.games
  add constraint games_title_length check (char_length(btrim(title)) between 1 and 160);

alter table public.game_submissions
  drop constraint if exists submissions_title_length;
alter table public.game_submissions
  add constraint submissions_title_length check (char_length(btrim(title)) between 1 and 160);

-- 3. Allow owning remakes/reboots with the same title and different release_year (matching game_catalog).
drop index if exists public.games_owner_title_key_unique_idx;
create unique index if not exists games_owner_title_year_unique_idx
  on public.games (owner_id, title_key, coalesce(release_year, 0))
  where owner_id is not null;

-- 4. Prevent newly created or re-linked games/submissions from binding to stub catalog entries (is_stub = true).
create or replace function public.apply_game_catalog_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  catalog public.game_catalog%rowtype;
begin
  if new.catalog_id is null then
    raise exception 'Выберите игру из каталога: свободное название добавить нельзя.' using errcode = '22023';
  end if;

  select * into catalog from public.game_catalog where id = new.catalog_id;
  if not found then
    raise exception 'Игра не найдена в каталоге.' using errcode = 'P0002';
  end if;
  if catalog.is_stub and (tg_op = 'INSERT' or new.catalog_id is distinct from old.catalog_id) then
    raise exception 'Эту архивную запись каталога нельзя выбрать для новой карточки.' using errcode = '22023';
  end if;

  new.title := catalog.title;
  new.developer := catalog.studio;
  new.release_year := catalog.release_year;
  new.genres := catalog.genres;
  return new;
end;
$$;

create or replace function public.apply_submission_catalog_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  catalog public.game_catalog%rowtype;
  resolved_catalog_id uuid;
begin
  if new.catalog_id is null then
    select id into resolved_catalog_id
    from public.game_catalog
    where title_key = translate(lower(regexp_replace(btrim(new.title), '\s+', ' ', 'g')), 'ё', 'е')
      and release_year_key = coalesce(new.release_year, 0)
      and is_stub = false
    limit 1;
    new.catalog_id := resolved_catalog_id;
  end if;

  if new.catalog_id is null then
    raise exception 'Выберите игру из каталога: свободное название добавить нельзя.' using errcode = '22023';
  end if;

  select * into catalog from public.game_catalog where id = new.catalog_id;
  if not found then
    raise exception 'Игра не найдена в каталоге.' using errcode = 'P0002';
  end if;
  if catalog.is_stub and (tg_op = 'INSERT' or new.catalog_id is distinct from old.catalog_id) then
    raise exception 'Эту архивную запись каталога нельзя выбрать для заявки.' using errcode = '22023';
  end if;

  new.title := catalog.title;
  new.developer := catalog.studio;
  new.release_year := catalog.release_year;
  new.genres := catalog.genres;
  return new;
end;
$$;

-- 5. Update approve_game_submission to support remakes (title_key + release_year) and reject stub catalog entries.
create or replace function public.approve_game_submission(p_submission_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  submission public.game_submissions%rowtype;
  catalog public.game_catalog%rowtype;
  approved_game_id uuid;
begin
  if not public.is_moderator() then
    raise exception 'Недостаточно прав для модерации.' using errcode = '42501';
  end if;

  select * into submission
  from public.game_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'Заявка не найдена.' using errcode = 'P0002';
  end if;
  if submission.status <> 'pending' then
    raise exception 'Эта заявка уже рассмотрена.' using errcode = '22023';
  end if;
  if submission.catalog_id is null then
    raise exception 'В заявке не выбрана игра из каталога.' using errcode = '22023';
  end if;

  select * into catalog from public.game_catalog where id = submission.catalog_id;
  if not found then
    raise exception 'Игра не найдена в каталоге.' using errcode = 'P0002';
  end if;
  if catalog.is_stub and submission.game_id is null then
    raise exception 'Нельзя одобрить заявку на архивную запись каталога.' using errcode = '22023';
  end if;

  if submission.game_id is not null then
    update public.games
    set catalog_id = catalog.id,
        title = catalog.title,
        developer = catalog.studio,
        release_year = catalog.release_year,
        genres = catalog.genres,
        image_path = submission.image_path,
        ratings = submission.ratings,
        review = submission.review,
        playtime_hours = submission.playtime_hours,
        background_position_list_x = submission.background_position_list_x,
        background_position_list_y = submission.background_position_list_y,
        background_scale_list = submission.background_scale_list,
        background_position_grid_x = submission.background_position_grid_x,
        background_position_grid_y = submission.background_position_grid_y,
        background_scale_grid = submission.background_scale_grid
    where id = submission.game_id;

    if not found then
      raise exception 'Игра для этой заявки больше не существует.' using errcode = 'P0002';
    end if;
    approved_game_id := submission.game_id;
  else
    if exists (
      select 1
      from public.games
      where owner_id = submission.user_id
        and (
          catalog_id = catalog.id
          or (title_key = catalog.title_key and coalesce(release_year, 0) = catalog.release_year_key)
        )
    ) then
      raise exception 'Такая игра уже есть в каталоге пользователя.' using errcode = '23505';
    end if;

    insert into public.games (
      id, catalog_id, title, developer, release_year, genres, image_path, ratings, review, playtime_hours,
      owner_id, background_position_list_x, background_position_list_y, background_scale_list,
      background_position_grid_x, background_position_grid_y, background_scale_grid
    ) values (
      submission.id, catalog.id, catalog.title, catalog.studio, catalog.release_year, catalog.genres,
      submission.image_path, submission.ratings, submission.review, submission.playtime_hours,
      submission.user_id, submission.background_position_list_x, submission.background_position_list_y,
      submission.background_scale_list, submission.background_position_grid_x,
      submission.background_position_grid_y, submission.background_scale_grid
    ) returning id into approved_game_id;
  end if;

  insert into public.user_games (user_id, game_id, ratings, review, playtime_hours)
  values (submission.user_id, approved_game_id, submission.ratings, submission.review, submission.playtime_hours)
  on conflict (user_id, game_id) do update
  set ratings = excluded.ratings,
      review = excluded.review,
      playtime_hours = excluded.playtime_hours;

  update public.game_submissions
  set status = 'approved', game_id = approved_game_id,
      moderated_by = (select auth.uid()), moderated_at = now(), moderator_note = null
  where id = p_submission_id;

  delete from public.game_submissions
  where user_id = submission.user_id
    and id <> p_submission_id
    and (
      game_id = approved_game_id
      or catalog_id = catalog.id
      or (
        translate(lower(regexp_replace(btrim(title), '\s+', ' ', 'g')), 'ё', 'е') = catalog.title_key
        and coalesce(release_year, 0) = catalog.release_year_key
      )
    );

  return approved_game_id;
end;
$$;

-- 6. Harden duplicate pending submission trigger: normalize ё -> е, restore advisory lock, check catalog_id + year.
create or replace function public.prevent_duplicate_pending_game_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_title text;
  normalized_year integer;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  normalized_title := translate(lower(regexp_replace(btrim(new.title), '\s+', ' ', 'g')), 'ё', 'е');
  normalized_year := coalesce(new.release_year, 0);

  perform pg_advisory_xact_lock(
    hashtext(new.user_id::text || ':' || coalesce(new.catalog_id::text, normalized_title || ':' || normalized_year::text))
  );

  -- Prevent duplicate pending submission for the same game, catalog entry, or normalized title+year.
  if exists (
    select 1
    from public.game_submissions as submissions
    where submissions.user_id = new.user_id
      and submissions.status = 'pending'
      and submissions.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and (
        (new.game_id is not null and submissions.game_id = new.game_id)
        or (new.catalog_id is not null and submissions.catalog_id = new.catalog_id)
        or (
          translate(lower(regexp_replace(btrim(submissions.title), '\s+', ' ', 'g')), 'ё', 'е') = normalized_title
          and coalesce(submissions.release_year, 0) = normalized_year
        )
      )
  ) then
    raise exception 'Заявка на эту игру уже ожидает проверки модератором.' using errcode = '23505';
  end if;

  -- For brand new games (game_id is null), prevent adding if already in user's catalog.
  if new.game_id is null and exists (
    select 1
    from public.games as games
    where games.owner_id = new.user_id
      and (
        (new.catalog_id is not null and games.catalog_id = new.catalog_id)
        or (games.title_key = normalized_title and coalesce(games.release_year, 0) = normalized_year)
      )
  ) then
    raise exception 'Такая игра уже есть в вашем каталоге.' using errcode = '23505';
  end if;

  -- For edited games (game_id is not null), prevent changing to another game already in user's catalog.
  if new.game_id is not null and exists (
    select 1
    from public.games as games
    where games.owner_id = new.user_id
      and games.id <> new.game_id
      and (
        (new.catalog_id is not null and games.catalog_id = new.catalog_id)
        or (games.title_key = normalized_title and coalesce(games.release_year, 0) = normalized_year)
      )
  ) then
    raise exception 'Игра с таким названием уже есть в вашем каталоге.' using errcode = '23505';
  end if;

  return new;
end;
$$;

-- 7. Reset viewed_at when a rejected submission is edited and resubmitted back to pending.
create or replace function public.reset_submission_viewed_at_on_resubmit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'rejected' and new.status = 'pending' then
    new.viewed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists game_submissions_reset_viewed_at_on_resubmit on public.game_submissions;
create trigger game_submissions_reset_viewed_at_on_resubmit
  before update of status on public.game_submissions
  for each row execute function public.reset_submission_viewed_at_on_resubmit();

-- 8. Allow profile owners to delete comments left on their own profile.
drop policy if exists "Authors and moderators can delete profile comments" on public.profile_comments;
drop policy if exists "Authors, profile owners, and moderators can delete profile comments" on public.profile_comments;
create policy "Authors, profile owners, and moderators can delete profile comments"
  on public.profile_comments for delete to authenticated
  using (
    author_id = (select auth.uid())
    or profile_id = (select auth.uid())
    or (select public.is_moderator())
  );

-- 9. Protect covers still referenced by pending/rejected submissions in delete_catalog_game.
create or replace function public.delete_catalog_game(p_title text, p_confirmation text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_game public.games%rowtype;
begin
  if nullif(btrim(p_title), '') is null then
    raise exception 'Введите название игры.' using errcode = '22023';
  end if;
  if p_confirmation is distinct from p_title then
    raise exception 'Подтверждение не совпадает с названием игры.' using errcode = '22023';
  end if;

  select * into target_game
  from public.games
  where title = btrim(p_title)
    and owner_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'В вашем каталоге игра с таким точным названием не найдена.' using errcode = 'P0002';
  end if;

  delete from public.games where id = target_game.id;

  if exists (select 1 from public.games where image_path = target_game.image_path)
     or exists (
       select 1
       from public.game_submissions
       where image_path = target_game.image_path
         and status in ('pending', 'rejected')
     )
     or split_part(target_game.image_path, '/', 1) <> (select auth.uid())::text then
    return null;
  end if;
  return target_game.image_path;
end;
$$;

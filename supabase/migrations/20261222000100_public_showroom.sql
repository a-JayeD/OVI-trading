-- Public showroom: sorting, and the photographer credit required by photo licences.

alter table public.vehicle_images add column credit text check (length(credit) <= 300);
comment on column public.vehicle_images.credit is 'Photographer and licence, shown publicly beside the photo';

-- Same function with p_sort added. Existing eight-argument calls keep working.
drop function app.public_catalogue(text, text, text, int, numeric, text, int, int);
create or replace function app.public_catalogue(
  p_brand text default null, p_body_type text default null, p_fuel text default null,
  p_min_year int default null, p_max_price numeric default null, p_search text default null,
  p_limit int default 24, p_offset int default 0, p_sort text default 'newest'
) returns table (
  stock_no text, title text, brand text, model text, variant text, model_year smallint,
  body_type text, fuel_type text, transmission text, drivetrain text, engine_cc int, mileage_km int,
  seats smallint, exterior_color text, interior_color text, condition text, auction_grade text,
  listing_status text, price numeric, price_on_request boolean, description text,
  features text[], image_ids uuid[], total_count bigint
)
language sql stable security definer set search_path = '' as $$
  with listed as (
    select v.*, b.name as brand_name, m.name as model_name,
           app.public_listing_status(v.status) as listing_status
    from public.vehicles v
    join public.vehicle_brands b on b.id = v.brand_id
    join public.vehicle_models m on m.id = v.model_id
    where v.is_public
  )
  select l.stock_no,
         coalesce(l.public_title, concat_ws(' ', l.model_year, l.brand_name, l.model_name, l.variant)),
         l.brand_name, l.model_name, l.variant, l.model_year, lb.label, lf.label, lt.label, ld.label,
         l.engine_cc, l.mileage_km, l.seats, l.exterior_color, l.interior_color, lc.label, l.auction_grade,
         l.listing_status,
         case when l.price_on_request or l.listing_status <> 'available' then null else l.listed_price end,
         l.price_on_request or l.listed_price is null,
         l.public_description, l.features,
         array(select i.id from public.vehicle_images i
               where i.vehicle_id = l.id and i.is_public and i.removed_at is null
               order by i.is_primary desc, i.sort_order limit 12),
         count(*) over ()
  from listed l
  left join public.lookups lb on lb.category = 'body_type' and lb.code = l.body_type
  left join public.lookups lf on lf.category = 'fuel_type' and lf.code = l.fuel_type
  left join public.lookups lt on lt.category = 'transmission' and lt.code = l.transmission
  left join public.lookups ld on ld.category = 'drivetrain' and ld.code = l.drivetrain
  left join public.lookups lc on lc.category = 'vehicle_condition' and lc.code = l.condition
  where l.listing_status <> 'hidden'
    and (p_brand is null or lower(l.brand_name) = lower(p_brand))
    and (p_body_type is null or l.body_type = p_body_type)
    and (p_fuel is null or l.fuel_type = p_fuel)
    and (p_min_year is null or l.model_year >= p_min_year)
    and (p_max_price is null or (not l.price_on_request and l.listed_price <= p_max_price))
    and (p_search is null or concat_ws(' ', l.brand_name, l.model_name, l.variant, l.model_year) ilike '%' || p_search || '%')
  order by (l.listing_status = 'available') desc,
           case when p_sort in ('price_asc', 'price_desc') and l.price_on_request then 1 else 0 end,
           case when p_sort = 'price_asc' then l.listed_price end asc nulls last,
           case when p_sort = 'price_desc' then l.listed_price end desc nulls last,
           case when p_sort = 'year_desc' then l.model_year end desc nulls last,
           case when p_sort = 'mileage_asc' then l.mileage_km end asc nulls last,
           l.created_at desc, l.stock_no
  limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
$$;
revoke all on function app.public_catalogue(text, text, text, int, numeric, text, int, int, text) from public;
grant execute on function app.public_catalogue(text, text, text, int, numeric, text, int, int, text) to anon, authenticated;

create function app.public_image_credits(p_stock_no text) returns table (image_id uuid, credit text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.credit
  from public.vehicle_images i
  join public.vehicles v on v.id = i.vehicle_id
  where v.is_public and v.stock_no = upper(trim(p_stock_no)) and app.public_listing_status(v.status) <> 'hidden'
    and i.is_public and i.removed_at is null and i.credit is not null
$$;
revoke all on function app.public_image_credits(text) from public;
grant execute on function app.public_image_credits(text) to anon, authenticated;

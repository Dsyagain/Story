create table if not exists accounts (
  stage text not null check (stage in ('production', 'preview')),
  viewer_id text not null check (char_length(viewer_id) between 1 and 2000),
  display_name text not null default '' check (char_length(display_name) <= 40),
  balance integer not null default 5 check (balance >= 0),
  last_checkin date,
  created_at timestamptz not null default now(),
  primary key (stage, viewer_id)
);

create table if not exists stories (
  id text primary key,
  stage text not null check (stage in ('production', 'preview')),
  author_id text not null check (char_length(author_id) between 1 and 2000),
  author_name text not null check (char_length(author_name) between 1 and 40),
  title text not null check (char_length(title) between 1 and 30),
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);

create index if not exists stories_stage_created_idx on stories (stage, created_at desc);

create index if not exists stories_author_idx on stories (stage, author_id, created_at desc);

create table if not exists reads (
  story_id text not null references stories (id),
  reader_id text not null check (char_length(reader_id) between 1 and 2000),
  created_at timestamptz not null default now(),
  primary key (story_id, reader_id)
);

-- Fictional starter stories so a new reader has something to open.
-- Preview rows stay in the preview partition and are not production data.
insert into accounts (stage, viewer_id, display_name, balance) values
  ('production', 'seed:xiaomo', '小墨', 0),
  ('production', 'seed:qinghe', '清荷', 0),
  ('production', 'seed:aning', '阿宁', 0)
on conflict (stage, viewer_id) do nothing;

insert into stories (id, stage, author_id, author_name, title, body, created_at) values
  (
    'a1000000-0000-4000-8000-000000000001',
    'production',
    'seed:xiaomo',
    '小墨',
    '晚风里的橘子',
    '楼下的橘子灯比月亮亮得早。我把窗推开一条缝，晚风就带着果皮的甜味进来。妈妈在厨房喊我盛饭，喊了两声，第三声变成了笑。那天其实没有大事：灯是暖的，饭是热的，作业也终于写完了。',
    now() - interval '3 days'
  ),
  (
    'a1000000-0000-4000-8000-000000000002',
    'production',
    'seed:qinghe',
    '清荷',
    '雨停的那一站',
    '公交在桥下停了很久。雨把车窗画成一条一条的河，有人把伞倒过来抖水，像抖掉一整天。到站的时候雨刚好停，地面还亮着。我走进那一小块干地方，忽然觉得今天也可以重新开始。',
    now() - interval '2 days'
  ),
  (
    'a1000000-0000-4000-8000-000000000003',
    'production',
    'seed:aning',
    '阿宁',
    '口袋里的星星',
    '小朋友把一颗玻璃珠递给我，说这是星星，晚上会亮。我把它装进外套口袋，走路时它轻轻碰着布。回到家，我把玻璃珠放在窗台。它没有亮，可窗外真的有星星。我对它说了声谢谢，它安静地待着，像听懂了。',
    now() - interval '1 hour'
  )
on conflict (id) do nothing;

insert into accounts (stage, viewer_id, display_name, balance)
select 'preview', viewer_id, display_name, balance
from accounts
where stage = 'production' and viewer_id like 'seed:%'
on conflict (stage, viewer_id) do nothing;

insert into stories (id, stage, author_id, author_name, title, body, created_at)
select
  case id
    when 'a1000000-0000-4000-8000-000000000001' then 'b1000000-0000-4000-8000-000000000001'
    when 'a1000000-0000-4000-8000-000000000002' then 'b1000000-0000-4000-8000-000000000002'
    else 'b1000000-0000-4000-8000-000000000003'
  end,
  'preview',
  author_id,
  author_name,
  title,
  body,
  created_at
from stories
where stage = 'production' and author_id like 'seed:%'
on conflict (id) do nothing;

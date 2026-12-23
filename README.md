# Simba Chess

Simba Chess is a static community and tournament site hosted on GitHub Pages, with Supabase providing authentication and persistent data. It supports player profiles, public club and event listings, membership requests, event registration, admin-entered match results, and tournament standings.

Tournament scoring is intentionally simple: **3 points for a win, 1 for a draw, 0 for a loss**. Standings are calculated from each tournament's registered players and recorded matches. Ties are ordered by points, then wins, then display name.

## What is hosted where

- **GitHub Pages:** the website files. The repository is configured to publish the `main` branch from the repository root.
- **Supabase Free plan:** email/password accounts and the PostgreSQL database.
- **No separate server is needed** for this version. RLS policies enforce who can read or change database records.

Free-plan quotas and inactivity rules can change; Supabase may pause inactive free projects. Keep an occasional database export if the project starts collecting important records.

## One-time setup

### 1. Create a Supabase project

Create a project on the Supabase Free plan. In the Supabase dashboard, open **SQL Editor**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql), and run it. This creates the tables, sign-up profile trigger, and row-level security policies.

### 2. Configure Supabase Auth

In **Authentication → URL Configuration**, set:

- **Site URL:** `https://benarri.github.io/Simba-Ches/`
- **Redirect URLs:** `https://benarri.github.io/Simba-Ches/`

Email confirmation can stay enabled. Players will need to confirm their email before signing in if that option is on.

### 3. Connect the website to your project

In Supabase, open **Project Settings → API** (or **Data API**) and copy the project URL and the public **anon/publishable** key. Put them into `config.js`:

```js
window.SIMBA_CONFIG = {
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseAnonKey: "YOUR-PUBLIC-ANON-OR-PUBLISHABLE-KEY"
};
```

The anon/publishable key is intended for browser apps. Database access is restricted by the RLS policies installed by `schema.sql`. **Never put the `service_role` or secret key in `config.js`, the website, or a public GitHub repository.**

Commit and push the `config.js` change to `main`. GitHub Pages will publish it automatically. After deployment, open the site and create your account.

### 4. Make your account the first site admin

After you have signed up (and confirmed your email, if required), go to **Supabase → SQL Editor** and run this query with your sign-up email:

```sql
insert into public.admins (user_id)
select id
from auth.users
where lower(email) = lower('YOUR-ACCOUNT-EMAIL')
on conflict (user_id) do nothing;
```

Reload the website. The **Admin dashboard** will appear. Use it to add clubs, announce tournaments, review membership requests, change event status, and record results.

## Using the site

1. Players create an account and choose a public display name.
2. They request membership in a club and register for an upcoming tournament.
3. An admin approves membership requests and updates event status as needed.
4. An admin records each round's pairings and result once. The leaderboard updates from those results.

The `matches_unique_pair_per_round` index prevents entering the same pairing twice in a round, regardless of board color. Admins can correct a result from the **Recorded results** list in the dashboard; standings recalculate immediately.

## Local checks

Run the standings tests with Node.js 18 or newer:

```sh
node --test tests/standings.test.mjs
```

The app is plain HTML, CSS, and JavaScript modules; no build step or paid hosting is required.

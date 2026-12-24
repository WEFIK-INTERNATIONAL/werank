# @wefik/store

The schema behind WeRank: projects, prompts, and the immutable record of what an assistant
retrieved and cited.

## Running migrations

```bash
DATABASE_URL=postgresql://... npm --prefix packages/store run migrate
```

Migrations are plain SQL in `migrations/`, applied in filename order, each in its own
transaction, recorded in `werank_migration` so they are applied once. Running it twice is safe.

The schema grants to whichever of `authenticated` (Supabase) or `werank_app` (self-hosted)
exists. **Roles are not created by the migration** — which roles exist is a property of the
deployment. Create `werank_app` before migrating a self-hosted database.

## Running the tests

They assert the behaviour of a real Postgres, so they need one. Without a database they
**skip** rather than pass: a tenancy suite that passes when it ran nothing reports safety it
never checked.

```bash
createdb werank_test
WERANK_TEST_DATABASE_URL=postgresql://localhost/werank_test npm --prefix packages/store test
```

## What the schema guarantees

Two things are enforced by the database rather than by application code, because application
code is one bug away from not enforcing them.

**Tenancy.** Row-level security is on and `FORCE`d from the first migration. `FORCE` matters:
without it the role that owns the tables — which is the role migrations run as — reads every
account's rows. Child tables are reached through their parent's ownership rather than by
copying `account_id` onto each table, so there is only one place the owner is recorded and no
way for two copies to disagree.

**History cannot be rewritten.** A run and its evidence cannot be updated, and a single run
cannot be deleted. Attempts fail with a permission error rather than the silent `UPDATE 0` that
row-level security alone produces. A trigger is the backstop for a role that has been granted
too much.

Deleting a project still removes everything under it. Immutability means history cannot be
*edited*; it does not mean an account cannot withdraw its data.

## Testing it yourself

The interesting queries:

```sql
-- what an assistant read and then chose not to use
select * from werank.retrieved_not_cited;

-- who the database thinks you are; null means no access
select werank.current_account();
```

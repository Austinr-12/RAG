# Credentials: inventory and rotation guide

This file lists every secret the app uses, where it lives, where to rotate it
and how to plug the new value back in. It contains no secret values. Any secret
that has appeared in a chat transcript, a log or a commit must be treated as
compromised until it is rotated.

## Rotation status

| Secret | Status |
|---|---|
| `OPENAI_API_KEY` | **Rotated 2026-10-12.** New key verified working from both `rag-knowledge-base/.env` and `rag-finetune/.env`; the old key returns 401. Why: on 2026-10-12 the previous key landed in a local commit through a smoke-test result file. GitHub push protection rejected the push and the commit was amended, so the key never reached the remote. The repository's pre-commit hook (`.githooks/pre-commit`) was added in response; it refuses key-shaped strings once enabled (see "Going forward"). |
| `CLERK_SECRET_KEY` | **Rotated 2026-09-10.** New key verified working (Clerk API 200). |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Unchanged. It does not rotate with the secret key and ships to browsers by design. |
| `DATABASE_URL` / `DIRECT_URL` password | **Reset 2026-10-13** after the Supabase project was restored from a pause (the restore invalidated the 2026-09-21 password). Verified: both connection URLs work, 1 document / 10 chunks intact. Gotcha: every character in the password outside `A-Za-z0-9-._~` must be percent-encoded (`#` is `%23`, a literal `%` is `%25`), otherwise clients decode it wrongly and authentication fails with `28P01`. |

## Why this matters

During early setup the database password, the OpenAI key and the Clerk secret
all appeared in AI-assistant chat transcripts. All three have since been rotated
(table above). Rotate again before:

- deploying to any URL that other people can reach
- storing any real user data
- any time a value is pasted somewhere it should not be

When you rotate a key, update the status table (date and how it was verified).

---

## What is in `.env`

`.env.example` lists every variable with placeholder values. Values may be
wrapped in double quotes, as `.env.example` does; quoting is the safer form for
the database URLs.

| Env var | What it is | Sensitivity |
|---|---|---|
| `OPENAI_API_KEY` | Bearer token for `api.openai.com`. Anyone holding it can spend the account's credits. | High |
| `CLERK_SECRET_KEY` | Server-side Clerk API key (starts with `sk_`). Anyone holding it can create sessions and read users. | High |
| `DATABASE_URL` | Postgres connection URL used by the running app. Contains the Supabase database password. | High |
| `DIRECT_URL` | Postgres connection URL used by the Prisma CLI (migrations). Same password as `DATABASE_URL`; they rotate together. | High |
| `CHAT_API_KEY` (optional) | Bearer token for a self-hosted chat server, only present when `CHAT_BASE_URL` is set. You mint it yourself (for example vLLM `--api-key`); rotate by restarting the server with a new value. | Medium |
| `UPSTASH_REDIS_REST_TOKEN` (optional) | Token for the Upstash Redis REST API, only present when the shared rate limiter is enabled. Rotate in the Upstash console. | Medium |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Client-side Clerk key (starts with `pk_`). Shipped to browsers, so not secret. | Public by design |
| `UPSTASH_REDIS_REST_URL` (optional) | Endpoint of the Upstash database. | Not sensitive |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `..._SIGN_UP_URL`, `..._SIGN_IN_FALLBACK_REDIRECT_URL`, `..._SIGN_UP_FALLBACK_REDIRECT_URL` | Route paths only. | Not sensitive |
| `CHAT_BASE_URL`, `CHAT_MODEL_ID`, `CHAT_MAX_HISTORY_CHARS` (optional) | Which chat model answers; see `src/lib/rag/model.ts`. | Not sensitive |

So there are three required secrets to manage (the OpenAI key, the Clerk secret
key and one database password that appears in two URLs) plus up to two optional
ones.

The app never sends `OPENAI_API_KEY` to a custom `CHAT_BASE_URL`: the custom
path always uses `CHAT_API_KEY` or a placeholder (covered by
`src/lib/rag/model.test.ts`). Hugging Face and Weights & Biases tokens for the
fine-tuning work belong to `../rag-finetune`, not to this app's `.env`.

### Which database URL does what

- `DATABASE_URL` is read by the running app (`src/lib/prisma.ts`, through the
  node-postgres driver adapter).
- `DIRECT_URL` is read only by the Prisma CLI (`prisma.config.ts`), for
  `prisma migrate` and related commands.
- Supabase's shared pooler host offers two modes: port **5432 is the session
  pooler** (behaves like a normal Postgres connection) and port **6543 is the
  transaction pooler** (meant for serverless deploys). This guide and
  `.env.example` use the session pooler on 5432 for both variables. If you put
  the transaction pooler in `DATABASE_URL`, keep `DIRECT_URL` on 5432.

---

## Rotation checklist

Do these in order. Restart `next dev` after `.env` is updated.

### 1. OpenAI API key

- Go to [platform.openai.com/api-keys](https://platform.openai.com/api-keys).
- Find the key for this project. OpenAI shows a masked preview, for example
  `sk-...XXXX`; match its last four characters against your `.env`.
- Revoke the old key.
- Create a new secret key:
  - Name: `rag-kb-dev` (or `rag-kb-prod` for a live environment)
  - Permissions: read and write on model capabilities (embeddings and chat
    need it); restrict everything you do not use.
- Copy the new key immediately; it is shown once.
- In `.env`:
  ```
  OPENAI_API_KEY="<new key>"
  ```
- No spaces around `=`. Save as UTF-8 without BOM.
- `../rag-finetune/.env` uses the same key; update it there too.

### 2. Clerk keys

- Go to [dashboard.clerk.com](https://dashboard.clerk.com), pick the app, then
  **API keys**.
- Each environment (development, production) has a publishable key
  (`pk_test_...` or `pk_live_...`) and a secret key (`sk_test_...` or
  `sk_live_...`).
- For the environment you are rotating, regenerate the secret key. This
  invalidates all sessions signed by the old key, so signed-in users are sent
  back to `/sign-in`. That is expected.
- The publishable key does not rotate automatically and is not a secret. You
  can leave it or regenerate it as well.
- In `.env`:
  ```
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="<publishable key>"
  CLERK_SECRET_KEY="<secret key>"
  ```

### 3. Supabase database password

- Go to [supabase.com/dashboard](https://supabase.com/dashboard) and pick the
  project (its reference id is the `<project-ref>` part of the URLs below).
- Settings → **Database** → **Reset database password**.
- Copy the new password before closing the dialog; it is not shown again.
- Open the **Connection string** view and copy the **Session pooler** URL
  (port 5432). It looks like:
  ```
  postgresql://postgres.<project-ref>:<password>@<region>.pooler.supabase.com:5432/postgres
  ```
- Put the new password in place of `<password>` and **percent-encode special
  characters**. Supabase-generated passwords do contain them: `#` → `%23`,
  `@` → `%40`, `%` → `%25`, `&` → `%26`, `/` → `%2F`, `?` → `%3F`. An unencoded
  `#` produces "invalid port number in database URL".
- In `.env`, update both variables (same URL, see "Which database URL does
  what"):
  ```
  DATABASE_URL="postgresql://postgres.<project-ref>:<password>@<region>.pooler.supabase.com:5432/postgres"
  DIRECT_URL="postgresql://postgres.<project-ref>:<password>@<region>.pooler.supabase.com:5432/postgres"
  ```

### 4. Verify

```powershell
cd rag-knowledge-base
# stop any running next dev process, then:
npx prisma migrate status
```

This should print `Database schema is up to date!`. A tenant/user error means
the password or the URL is wrong.

```powershell
npm run dev
```

Sign in, upload a document, ask a chat question. If all three work, the Clerk
keys, the database password and the OpenAI key are all correct.

---

## Going forward

- Enable the credential pre-commit hook once per clone. Without this step the
  hook does not run:
  ```powershell
  git config core.hooksPath .githooks
  ```
  It refuses commits whose staged files contain key-shaped strings (OpenAI,
  Clerk, Hugging Face, GitHub, AWS, W&B keys, and database URLs with a
  password) and prints only the file name and line number.
- Never paste secrets into a chat, ticket or issue tracker, including AI
  coding assistants. To reference one, show only the last four characters.
- Never commit `.env`. It is in `.gitignore`; verify with:
  ```powershell
  git check-ignore -v .env
  ```
  This should print a line pointing at `.gitignore`.
- When deploying, put secrets in the platform's secret manager, never in a
  committed file.
- Rotate on any suspicion of compromise.

---

## If a key leaks

1. Revoke it in the provider dashboard first (links above). This stops the
   damage regardless of what else you do.
2. Rotate it with the checklist above.
3. For OpenAI, also check **Usage** in the dashboard for unexpected activity
   in the past 24 hours, and set a low hard cap under Settings → Limits.

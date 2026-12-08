# Cloud Workbench

Cloud mode reuses the static Workbench and adds one Vercel Function. Build with `NEXT_PUBLIC_WORKBENCH_CLOUD=1` on the cloud project. The daemon build continues to use its local storage and CLI transport.

## Deploy

1. Apply `migrations/20261207143831_cloud_workbench.sql` and then `migrations/20261208004500_team_workspaces_realtime.sql` to a Supabase project. The migrations install team workspaces, invite links, member RLS policies, versioned workspace state, Supabase Realtime publication on `proto_project_state`, public read-only snapshots, and per-account AI allowance.
2. In Supabase Auth → Providers → Email: enable **Email** sign-in and disable **Confirm email** so teammates can sign up with Email + Password and join shared invite links (`/?invite=<token>`) immediately without configuring an external SMTP provider.
3. Add these variables to the cloud Vercel project and deploy with the repository's root `vercel.json`.
4. To deliver password reset emails to workspace users, configure custom SMTP in Supabase Auth and allow `https://proto-dsgn-cloud.vercel.app/?reset-password=1` under Auth → URL Configuration. The default recovery email uses `{{ .ConfirmationURL }}` and opens in the browser that requested the link. For a recovery link that opens on another device, configure the recovery email template to point to `{{ .RedirectTo }}&token_hash={{ .TokenHash }}` instead.

| Variable | Use |
| --- | --- |
| `NEXT_PUBLIC_WORKBENCH_CLOUD` | Set to `1` at build time. |
| `SUPABASE_URL` | Supabase project URL. |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key, or use `SUPABASE_ANON_KEY` for a legacy anon JWT. |
| `AI_GATEWAY_API_KEY` | Gateway credential when Vercel OIDC is unavailable. |
| `OPENAI_API_KEY` | Optional direct OpenAI credential. Takes precedence over the gateway. |
| `WORKBENCH_CLOUD_MODEL` | Optional model override. Defaults to `openai/gpt-5-mini` through the gateway and `gpt-5-mini` through OpenAI. |

The Vercel function uses its request-scoped OIDC token when the gateway key is absent. The provider credential remains server-side. No Supabase service-role key is required. The database allocates up to 12 model requests per account per hour.

A cloud project has a private revision history and annotations. Publishing creates a read-only snapshot reachable through a random URL. Publishing a different revision or screen replaces the previous URL. Revocation removes access immediately. React runs in a sandboxed browser frame and cloud generation returns bounded source files without shell or dependency access. The cloud editor uses the inspector for React element edits and annotations. The preview frame's text-capture and Figma clipboard features use same-origin DOM access and are available in local mode.

## Verify a deployment

Create a project as account A, edit a screen with an AI prompt, reload, and open an older version. Add an annotation and check it survives a reload. Sign in as account B and confirm it cannot load A's project URL. Publish a version and open its link while signed out. Revoke the link and confirm it returns a missing preview. With a test account, use **Forgot password?**, open the delivered link, set a new password, then sign out and sign back in with the new password.

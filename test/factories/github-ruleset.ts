/**
 * The ruleset `body` as GitHub's `GET /repos/acme/trading-exile/rulesets/<id>` answers it: the same keys plus the
 * read-only ones GitHub adds (`id`, `source`, `source_type`, `node_id`, `_links`, `created_at`, `updated_at`,
 * `current_user_can_bypass`).
 */
export const asGitHubAnswers = ({ id, body }: { id: number; body: unknown }) =>
  Object.assign({}, body, {
    id,
    source: "acme/trading-exile",
    source_type: "Repository",
    node_id: `RRS_${id}`,
    _links: {
      self: {
        href: `https://api.github.com/repos/acme/trading-exile/rulesets/${id}`,
      },
    },
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    current_user_can_bypass: "always",
  });

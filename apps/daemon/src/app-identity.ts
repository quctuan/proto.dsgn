// Single source of truth for how the app identifies itself to the outside
// world: MCP serverInfo, OAuth dynamic client registration, and user-facing
// MCP copy. Machine-protocol identifiers that predate the rebrand
// (`ui://open-design/...` resource URIs, `OD_*` env vars, the
// `open-design-live-artifacts` internal server name) are wire compatibility,
// not branding, and intentionally do not change here.

export const APP_DISPLAY_NAME = 'proto.dsgn';

/** Public web origin that serves the brand assets. Keep in sync with the web
 * app's `protoCloudOrigin` (`apps/web/src/runtime/workbench-cloud.ts`). */
export const APP_CLOUD_ORIGIN = 'https://proto-dsgn-cloud.vercel.app';

/** Public 512×512 Proto XOR Frames brand icon served over HTTPS with CORS
 * and `image/png`. OAuth providers fetch this URL to render the consent
 * screen, so it must stay a stable HTTPS URL. */
export const APP_LOGO_URI =
  'https://cdn.jsdelivr.net/gh/quctuan/proto.dsgn@main/assets/brand-kit/png/app-icon-dark-512.png';

/** Public OAuth Client ID Metadata Document (CIMD) used when an MCP
 * authorization server advertises `client_id_metadata_document_supported: true`.
 * Lets providers such as WorkOS AuthKit / Granola verify and render Proto's
 * brand name and XOR Frames logo instead of an anonymous `?` placeholder. */
export const MCP_CLIENT_METADATA_DOCUMENT_URI =
  'https://cdn.jsdelivr.net/gh/quctuan/proto.dsgn@main/apps/web/public/mcp-oauth-client.json';

/** MCP `serverInfo.name` presented to MCP hosts. */
export const MCP_SERVER_NAME = 'proto-dsgn';

/** RFC 7591 `client_name` presented when registering this app as an OAuth
 * client of an external MCP server. */
export const MCP_CLIENT_NAME = 'Proto';

/**
 * Bump when the OAuth client identity above changes in a way that must not
 * reuse previously registered clients (name, logo, or URI). Cached
 * registrations stamped with an older (or no) version are re-registered.
 */
export const MCP_CLIENT_IDENTITY_VERSION = 'proto-dsgn-client-v2';

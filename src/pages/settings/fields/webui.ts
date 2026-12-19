import type { Section } from '../model'

/** Web UI: the server, authentication, an alternative UI, security headers, reverse proxies and dynamic DNS. */
export const webui: readonly Section[] = [
  {
    id: 'server',
    fields: [
      { id: 'web_ui_address', kind: 'text', help: true, mono: true },
      { id: 'web_ui_port', kind: 'number', min: 1, max: 65535 },
      { id: 'web_ui_upnp', kind: 'switch' },
      { id: 'use_https', kind: 'switch' },
      { id: 'web_ui_https_cert_path', kind: 'path', pathMode: 'files', required: true, dependsOn: 'use_https' },
      { id: 'web_ui_https_key_path', kind: 'path', pathMode: 'files', required: true, dependsOn: 'use_https' },
    ],
  },
  {
    id: 'auth',
    fields: [
      { id: 'web_ui_username', kind: 'text', required: true, minLength: 3 },
      // Never sent back by the server: typed to change it, left empty to keep it.
      { id: 'web_ui_password', kind: 'password', writeOnly: true, presentIf: 'web_ui_username', minLength: 6, placeholder: 'pw_keep' },
      { id: 'bypass_local_auth', kind: 'switch' },
      { id: 'bypass_auth_subnet_whitelist_enabled', kind: 'switch' },
      {
        id: 'bypass_auth_subnet_whitelist',
        kind: 'textarea',
        help: true,
        rows: 4,
        mono: true,
        dependsOn: 'bypass_auth_subnet_whitelist_enabled',
      },
      { id: 'web_ui_max_auth_fail_count', kind: 'number', unit: 'times', min: 0 },
      { id: 'web_ui_ban_duration', kind: 'number', unit: 's', min: 1 },
      { id: 'web_ui_session_timeout', kind: 'number', unit: 's', min: 0 },
      // 5.3+
      { id: 'web_ui_sessions_count_limit', kind: 'number', min: 0, help: 'h.zero_unlimited' },
    ],
  },
  // 5.2+: a key other programs send instead of signing in; made and removed by requests of its own, not by saving.
  { id: 'apikey', note: true, extra: 'api-key', fields: [] },
  {
    id: 'altui',
    warn: 'altui_warn',
    fields: [
      { id: 'alternative_webui_enabled', kind: 'switch' },
      { id: 'alternative_webui_path', kind: 'path', pathMode: 'dirs', required: true, dependsOn: 'alternative_webui_enabled' },
    ],
  },
  {
    id: 'security',
    fields: [
      { id: 'web_ui_clickjacking_protection_enabled', kind: 'switch' },
      { id: 'web_ui_csrf_protection_enabled', kind: 'switch' },
      { id: 'web_ui_secure_cookie_enabled', kind: 'switch' },
      { id: 'web_ui_host_header_validation_enabled', kind: 'switch' },
      { id: 'web_ui_domain_list', kind: 'text', help: true, mono: true, dependsOn: 'web_ui_host_header_validation_enabled' },
    ],
  },
  {
    id: 'headers',
    fields: [
      { id: 'web_ui_use_custom_http_headers_enabled', kind: 'switch' },
      {
        id: 'web_ui_custom_http_headers',
        kind: 'textarea',
        help: true,
        rows: 4,
        mono: true,
        dependsOn: 'web_ui_use_custom_http_headers_enabled',
      },
    ],
  },
  {
    id: 'revproxy',
    fields: [
      { id: 'web_ui_reverse_proxy_enabled', kind: 'switch' },
      { id: 'web_ui_reverse_proxies_list', kind: 'text', help: true, mono: true, dependsOn: 'web_ui_reverse_proxy_enabled' },
    ],
  },
  {
    id: 'dyndns',
    fields: [
      { id: 'dyndns_enabled', kind: 'switch' },
      {
        id: 'dyndns_service',
        kind: 'select',
        options: [
          { value: '0', label: 'o.dyndns.0' },
          { value: '1', label: 'o.dyndns.1' },
        ],
        dependsOn: 'dyndns_enabled',
      },
      { id: 'dyndns_domain', kind: 'text', dependsOn: 'dyndns_enabled' },
      { id: 'dyndns_username', kind: 'text', dependsOn: 'dyndns_enabled' },
      { id: 'dyndns_password', kind: 'password', presentIf: 'dyndns_username', dependsOn: 'dyndns_enabled' },
    ],
  },
]

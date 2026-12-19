/** The WebUI's mark: a blue rounded tile with a download arrow (the same drawing as the favicon in index.html). */
export function BrandLogo(props: { size?: number }) {
  const size = () => props.size ?? 26
  return (
    <svg class="brand-logo" width={size()} height={size()} viewBox="0 0 32 32" aria-hidden="true">
      <rect class="brand-logo-tile" width="32" height="32" rx="8" />
      <path
        class="brand-logo-arrow"
        d="M16 7v13m-5.5-5.5L16 20l5.5-5.5M9 25h14"
        fill="none"
        stroke-width="3"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}
